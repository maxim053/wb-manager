import { AbEngine } from './engine';
import {
  Injectable,
  Inject,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { EntityManager } from 'typeorm';
import { db } from '../data-source';
import { env } from '../env';
import { WbContentClient } from '../wb/content.client';
import { WbPromotionClient } from '../wb/promotion.client';
import { WbError } from '../wb/transport';
import { calculate } from './calc';
import { activeVariant, moscowDate, quotas } from './rotation';
import { createSchema, config, parse, variantSchema } from './schema';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { mkdir, writeFile, unlink, readFile } from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
export const uploadRoot = path.resolve(
  process.env.AB_UPLOAD_DIR || '/app/uploads/ab',
);
@Injectable()
export class AbService {
  private logger = new Logger('AbTests');
  constructor(
    @Inject(WbContentClient) private content: WbContentClient,
    @Inject(AbEngine) private engine: AbEngine,
    @Inject(WbPromotionClient) private promotion: WbPromotionClient,
  ) {}
  private async locked<T>(
    id: string,
    fn: (t: any, em: EntityManager) => Promise<T>,
  ): Promise<T> {
    try {
      return await db.transaction(async (em) => {
        // Share the plan worker's lock so draft uploads cannot race a start.
        await em.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1,913))',
          [id],
        );
        const [t] = await em.query(
          'SELECT *,start_date::text,end_date::text FROM ab_tests WHERE id=$1 FOR UPDATE',
          [id],
        );
        if (!t) throw new NotFoundException('Тест не найден');
        return fn(t, em);
      });
    } catch (e) {
      if ((e as any).code === '23505')
        throw new ConflictException(
          'У товара уже есть running-тест или метка варианта занята',
        );
      if ((e as any).code === '23503')
        throw new BadRequestException('Связанная запись не найдена');
      throw e;
    }
  }
  async catalog(query: unknown) {
    const q = parse(
      z.object({
        search: z.string().max(500).default(''),
        product_id: z.uuid().optional(),
        page: z.coerce.number().int().min(1).default(1),
      }),
      query,
    );
    const pattern = '%' + q.search.replace(/[\\%_]/g, '\\$&') + '%';
    const where =
      'WHERE name ILIKE $1 OR nm_id ILIKE $1 OR vendor_code ILIKE $1';
    const [{ count }] = await db.query(
      'SELECT count(*) FROM products ' + where,
      [pattern],
    );
    const products = await db.query(
      'SELECT id,nm_id,name,vendor_code,photos FROM products ' +
        where +
        ' ORDER BY name,id LIMIT 12 OFFSET $2',
      [pattern, (q.page - 1) * 12],
    );
    const campaigns = q.product_id
      ? await db.query(
          "SELECT c.id,c.name,c.wb_campaign_id FROM campaigns c JOIN campaign_products cp ON cp.campaign_id=c.id WHERE cp.product_id=$1 AND c.status='9' ORDER BY c.name,c.id",
          [q.product_id],
        )
      : [];
    return {
      products,
      campaigns,
      total: Number(count),
      page: q.page,
      limit: 12,
      worker_enabled: env.CRON_ENABLED === 'true',
      mock: this.content.mock,
    };
  }
  async create(body: unknown, userId: string) {
    const d = parse(createSchema, body);
    if (
      d.schedule &&
      (d.variants.length > 5 || d.schedule.max_days < d.variants.length)
    )
      throw new BadRequestException(
        'Нужно 2–5 фото; максимум дней не меньше числа фото',
      );
    if (new Set(d.variants.map((v) => v.label)).size !== d.variants.length)
      throw new BadRequestException('Метки вариантов должны быть уникальны');
    return db.transaction(async (em) => {
      let campaign: any;
      if (z.uuid().safeParse(d.campaign_id).success) {
        [campaign] = await em.query('SELECT * FROM campaigns WHERE id=$1', [
          d.campaign_id,
        ]);
        if (!campaign) throw new NotFoundException('Кампания не найдена');
      } else {
        [campaign] = await em.query(
          'INSERT INTO campaigns(wb_campaign_id) VALUES($1) ON CONFLICT(wb_campaign_id) DO UPDATE SET wb_campaign_id=excluded.wb_campaign_id RETURNING *',
          [d.campaign_id],
        );
      }

      const [p] = await em.query(
        'SELECT id FROM products WHERE id=$1 FOR UPDATE',
        [d.product_id],
      );
      if (!p) throw new NotFoundException('Товар не найден');
      if (
        (
          await em.query(
            "SELECT id FROM ab_tests WHERE product_id=$1 AND status='running'",
            [d.product_id],
          )
        ).length
      )
        throw new ConflictException('У товара уже есть running-тест');
      const [t] = await em.query(
        'INSERT INTO ab_tests(product_id,campaign_id,name,hypothesis,strategy,control_hours,min_impressions,wilson_z,winner_threshold_pp,daily_impressions,end_date,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *',
        [
          d.product_id,
          campaign.id,
          d.name,
          d.hypothesis ?? null,
          d.strategy,
          d.control_hours,
          d.min_impressions,
          d.wilson_z,
          d.winner_threshold_pp,
          d.daily_impressions ?? null,
          d.end_date ?? null,
          userId,
        ],
      );
      await em.query('UPDATE ab_tests SET wb_campaign_id=$1 WHERE id=$2', [
        campaign.wb_campaign_id,
        t.id,
      ]);
      for (const [i, v] of d.variants.entries())
        await em.query(
          'INSERT INTO ab_variants(test_id,label,image_url,sort_order) VALUES($1,$2,$3,$4)',
          [t.id, v.label, v.image_url ?? null, v.sort_order || i],
        );
      if (d.schedule) {
        if (
          campaign.status !== '9' ||
          !(
            await em.query(
              'SELECT 1 FROM campaign_products WHERE campaign_id=$1 AND product_id=$2',
              [campaign.id, d.product_id],
            )
          ).length
        )
          throw new BadRequestException(
            'Выберите активную кампанию этого товара',
          );
        await em.query(
          'INSERT INTO ab_plans(test_id,product_id,config) VALUES($1,$2,$3)',
          [t.id, d.product_id, JSON.stringify(d.schedule)],
        );
      }
      t.wb_campaign_id = campaign.wb_campaign_id;
      return t;
    });
  }
  async list(query: unknown) {
    const q = parse(
      z.object({
        status: z
          .enum(['draft', 'running', 'paused', 'completed', 'insufficient'])
          .optional(),
        product_id: z.uuid().optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
      query,
    );
    const where =
      ' WHERE ($1::text IS NULL OR t.status::text=$1) AND ($2::uuid IS NULL OR t.product_id=$2)';
    const args = [q.status ?? null, q.product_id ?? null];
    const [{ count }] = await db.query(
      'SELECT count(*) FROM ab_tests t' + where,
      args,
    );
    const items = await db.query(
      'SELECT t.*,p.nm_id,p.name AS product_name FROM ab_tests t JOIN products p ON p.id=t.product_id' +
        where +
        ' ORDER BY t.created_at DESC,t.id LIMIT $3 OFFSET $4',
      [...args, q.limit, (q.page - 1) * q.limit],
    );
    for (const t of items) {
      t.calculation = await this.report(t.id);
      const [plan] = await db.query(
        'SELECT status,config,state FROM ab_plans WHERE test_id=$1',
        [t.id],
      );
      t.execution_status = plan?.status || t.status;
      if (plan) t.schedule = plan.config;
    }
    return { items, total: Number(count), page: q.page, limit: q.limit };
  }
  async detail(id: string) {
    const [t] = await db.query(
      'SELECT t.*,t.start_date::text,t.end_date::text,p.nm_id,p.name AS product_name,c.name AS campaign_name FROM ab_tests t JOIN products p ON p.id=t.product_id LEFT JOIN campaigns c ON c.id=t.campaign_id WHERE t.id=$1',
      [id],
    );
    if (!t) throw new NotFoundException('Тест не найден');
    const variants = await db.query(
      'SELECT * FROM ab_variants WHERE test_id=$1 ORDER BY sort_order,id',
      [id],
    );
    const observations = await db.query(
      'SELECT * FROM ab_observations WHERE test_id=$1 ORDER BY observed_at DESC LIMIT 200',
      [id],
    );
    const [plan] = await db.query('SELECT * FROM ab_plans WHERE test_id=$1', [
      id,
    ]);
    return {
      ...t,
      execution_status: plan?.status || t.status,
      schedule: plan?.config || null,
      execution: plan
        ? {
            ...plan.state,
            original_path: undefined,
            original_hash: undefined,
            current_hash: undefined,
          }
        : null,
      events: plan
        ? await db.query(
            'SELECT id,at,kind,message FROM ab_events WHERE test_id=$1 ORDER BY at DESC,id DESC LIMIT 100',
            [id],
          )
        : [],
      variants,
      observations,
      calculation: await this.report(id),
      notes: this.notes(t),
    };
  }
  notes(t: any) {
    return [
      t.strategy === 'daily'
        ? 'Последовательное сравнение по дням (МСК), не рандомизированный эксперимент.'
        : 'Последовательная ротация по накопительным квотам; переключение на границе снимка.',
      t.meta.observation_only
        ? 'Только наблюдение: автоматическая смена обложки WB не подтверждена.'
        : 'Смена обложки подтверждается ответом WB.',
      this.promotion.mock
        ? 'Синтетические данные MOCK, не результат реального эксперимента.'
        : 'Статистика WB агрегирована по дням; изменения внутри дня и задержки WB ограничивают точность атрибуции.',
      'Порог подтверждения: 2 × min_impressions для каждого варианта. Статистическая отметка не доказывает причинный эффект обложки.',
    ];
  }
  async report(id: string, em = db.manager) {
    const [t] = await em.query('SELECT * FROM ab_tests WHERE id=$1', [id]);
    if (!t) throw new NotFoundException();
    const [plan] = await em.query('SELECT * FROM ab_plans WHERE test_id=$1', [
      id,
    ]);
    if (plan) return this.engine.result(t, plan, em);
    const rows = await em.query(
      'SELECT v.id,v.label,v.image_url,v.image_path,v.upload_status,COALESCE(sum(o.impressions),0)::int AS impressions,COALESCE(sum(o.clicks),0)::int AS clicks,COALESCE(sum(o.spend),0)::float AS spend,COALESCE(sum(o.orders),0)::int AS orders FROM ab_variants v LEFT JOIN ab_observations o ON o.variant_id=v.id WHERE v.test_id=$1 GROUP BY v.id ORDER BY v.sort_order,v.id',
      [id],
    );
    return {
      ...calculate(
        rows,
        t.min_impressions,
        Number(t.wilson_z),
        Number(t.winner_threshold_pp),
      ),
      notes: this.notes(t),
    };
  }
  async patch(id: string, body: unknown) {
    const d = parse(
      z
        .object({
          ...config,
          control_hours: config.control_hours.removeDefault(),
          min_impressions: config.min_impressions.removeDefault(),
          wilson_z: config.wilson_z.removeDefault(),
          winner_threshold_pp: config.winner_threshold_pp.removeDefault(),
        })
        .partial()
        .strict(),
      body,
    );
    if (
      (await db.query('SELECT 1 FROM ab_plans WHERE test_id=$1', [id])).length
    )
      throw new BadRequestException(
        'План фиксируется при создании. Для другого расписания создайте новый тест.',
      );
    return this.locked(id, async (t, em) => {
      if (['completed', 'insufficient'].includes(t.status))
        throw new ConflictException('Тест завершён');
      if (d.strategy && t.status !== 'draft')
        throw new ConflictException('Стратегия меняется только в draft');
      if (d.end_date && t.start_date && d.end_date < t.start_date)
        throw new BadRequestException('Дата окончания раньше начала');
      const entries = Object.entries(d);
      if (entries.length) {
        await em.query(
          `UPDATE ab_tests SET ${entries.map(([key], i) => `${key}=$${i + 1}`).join(',')},updated_at=now() WHERE id=$${entries.length + 1}`,
          [...entries.map(([, v]) => v), id],
        );
      }
      return { id, ...d };
    });
  }
  async variant(
    id: string,
    body: any,
    file?: { buffer: Buffer; mimetype: string },
    variantId?: string,
  ) {
    const d = parse(
      variantId
        ? variantSchema
            .extend({
              sort_order: variantSchema.shape.sort_order.removeDefault(),
            })
            .partial()
        : variantSchema,
      body,
    );
    let saved: string | undefined;
    try {
      return await this.locked(id, async (t, em) => {
        if (t.status !== 'draft')
          throw new ConflictException('Варианты меняются только в draft');
        let old: any;
        if (variantId) {
          [old] = await em.query(
            'SELECT * FROM ab_variants WHERE id=$1 AND test_id=$2',
            [variantId, id],
          );
          if (!old) throw new NotFoundException('Вариант не найден');
        } else if (
          (await em.query('SELECT id FROM ab_variants WHERE test_id=$1', [id]))
            .length >=
          ((await em.query('SELECT 1 FROM ab_plans WHERE test_id=$1', [id]))
            .length
            ? 5
            : 20)
        )
          throw new BadRequestException(
            'Достигнут лимит фотографий для этого теста',
          );
        if (file) {
          if (
            !['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)
          )
            throw new BadRequestException('Допустимы PNG, JPEG, WebP');
          let bytes: Buffer;
          try {
            const decoder = sharp(file.buffer, { limitInputPixels: 40000000 });
            const meta = await decoder.metadata();
            if (
              (await em.query('SELECT 1 FROM ab_plans WHERE test_id=$1', [id]))
                .length &&
              ((meta.width || 0) < 700 || (meta.height || 0) < 900)
            )
              throw new BadRequestException(
                'Фото должно быть не меньше 700 × 900 пикселей',
              );
            if (!['png', 'jpeg', 'webp'].includes(meta.format || ''))
              throw new Error();
            bytes = await decoder.rotate().webp().toBuffer();
          } catch (e) {
            if (e instanceof BadRequestException) throw e;
            throw new BadRequestException(
              'Повреждённое или недопустимое изображение',
            );
          }
          saved = randomUUID() + '.webp';
          await mkdir(uploadRoot, { recursive: true });
          await writeFile(path.join(uploadRoot, saved), bytes);
        }
        let v;
        if (variantId) {
          [[v]] = await em.query(
            "UPDATE ab_variants SET label=$1,image_url=$2,image_path=$3,sort_order=$4,upload_status='pending' WHERE id=$5 RETURNING *",
            [
              d.label ?? old.label,
              file
                ? null
                : d.image_url === undefined
                  ? old.image_url
                  : d.image_url,
              saved ?? (d.image_url ? null : old.image_path),
              d.sort_order ?? old.sort_order,
              variantId,
            ],
          );
        } else {
          [v] = await em.query(
            'INSERT INTO ab_variants(test_id,label,image_url,image_path,sort_order) VALUES($1,$2,$3,$4,$5) RETURNING *',
            [
              id,
              d.label,
              file ? null : (d.image_url ?? null),
              saved ?? null,
              d.sort_order ?? 0,
            ],
          );
        }
        return v;
      });
    } catch (e) {
      if (saved) await unlink(path.join(uploadRoot, saved)).catch(() => {});
      throw e;
    }
  }
  async deleteVariant(id: string, vid: string) {
    return this.locked(id, async (t, em) => {
      if (t.status !== 'draft') throw new ConflictException('Только draft');
      const rows = await em.query(
        'SELECT id FROM ab_variants WHERE test_id=$1',
        [id],
      );
      if (rows.length <= 2)
        throw new BadRequestException('Нужно минимум два варианта');
      const result = await em.query(
        'DELETE FROM ab_variants WHERE test_id=$1 AND id=$2 RETURNING id',
        [id, vid],
      );
      if (!result[0].length) throw new NotFoundException();
      return { deleted: true };
    });
  }
  async image(id: string, vid: string) {
    const [v] = await db.query(
      'SELECT image_path FROM ab_variants WHERE test_id=$1 AND id=$2',
      [id, vid],
    );
    if (!v?.image_path) throw new NotFoundException();
    return readFile(path.join(uploadRoot, path.basename(v.image_path)));
  }
  private async apply(t: any, v: any, em: EntityManager) {
    if (this.content.mock) {
      if (this.content.mock)
        await this.content.saveMedia({
          nmId: t.nm_id,
          urls: [v.image_url || 'mock'],
        });
      await em.query(
        "UPDATE ab_variants SET upload_status='skipped' WHERE id=$1",
        [v.id],
      );
      t.meta.observation_only = true;
      return;
    }
    try {
      let result;
      if (v.image_path) {
        result = await this.content.saveMedia({
          nmId: t.nm_id,
          urls: [],
          file: await readFile(
            path.join(uploadRoot, path.basename(v.image_path)),
          ),
        });
      } else {
        const c = await this.content.getCardByNmId(t.nm_id);
        const urls = [
          v.image_url,
          ...c.photos
            .slice(1)
            .map((p) => p.big)
            .filter((x): x is string => !!x),
        ];
        if (typeof c.video === 'string') urls.push(c.video);
        result = await this.content.saveMedia({ nmId: t.nm_id, urls });
      }
      await em.query(
        'UPDATE ab_variants SET upload_status=$1,wb_media_id=$2 WHERE id=$3',
        [
          result.updated ? 'uploaded' : 'pending',
          result.media_id ?? null,
          v.id,
        ],
      );
      if (!result.updated) {
        t.meta.observation_only = true;
        t.meta.error = 'Медиа отправлено; подтверждение WB ещё не получено';
      }
    } catch (e) {
      const denied = e instanceof WbError && e.code === 'WB_AUTH';
      await em.query('UPDATE ab_variants SET upload_status=$1 WHERE id=$2', [
        denied ? 'skipped' : 'failed',
        v.id,
      ]);
      t.meta.observation_only = true;
      t.meta.error = denied
        ? 'Нет права записи WB; только наблюдение'
        : 'Не удалось сменить обложку WB';
    }
  }
  async transition(id: string, action: string, body: unknown = {}) {
    if (
      (await db.query('SELECT 1 FROM ab_plans WHERE test_id=$1', [id])).length
    )
      return this.engine.command(id, action, body);
    return this.locked(id, async (t, em) => {
      if (action === 'pause') {
        if (t.status !== 'running')
          throw new ConflictException('Пауза только из running');
        await em.query(
          "UPDATE ab_tests SET status='paused',updated_at=now() WHERE id=$1",
          [id],
        );
        return { id, status: 'paused' };
      }
      if (action === 'complete') {
        if (!['running', 'paused'].includes(t.status))
          throw new ConflictException('Завершение только running/paused');
        const d = parse(
          z.object({ conclusion: z.string().max(20000).default('') }).strict(),
          body,
        );
        const calc = await this.report(id, em);
        await em.query(
          "UPDATE ab_tests SET status='completed',conclusion=$1,winner_variant_id=$2,end_date=COALESCE(end_date,$3::date),updated_at=now() WHERE id=$4",
          [d.conclusion, calc.winner_variant_id, moscowDate(new Date()), id],
        );
        return { id, status: 'completed', calculation: calc };
      }
      if (
        !['draft', 'paused'].includes(t.status) ||
        (action === 'resume' && t.status !== 'paused')
      )
        throw new ConflictException('Старт только из draft/paused');
      if (
        (
          await em.query(
            "SELECT 1 FROM ab_plans WHERE product_id=$1 AND status IN ('scheduled','running','paused','restoring','needs_review')",
            [t.product_id],
          )
        ).length
      )
        throw new ConflictException('Товар зарезервирован планом тестирования');
      const today = moscowDate(new Date());
      if (t.end_date && t.end_date < today)
        throw new BadRequestException('Дата окончания в прошлом');
      const variants = await em.query(
        'SELECT * FROM ab_variants WHERE test_id=$1 ORDER BY sort_order,id',
        [id],
      );
      if (
        variants.length < 2 ||
        variants.some((v: any) => !v.image_path && !v.image_url)
      )
        throw new BadRequestException(
          'Нужно минимум два варианта с изображениями',
        );
      await em.query('SELECT id FROM products WHERE id=$1 FOR UPDATE', [
        t.product_id,
      ]);
      if (
        (
          await em.query(
            "SELECT id FROM ab_tests WHERE product_id=$1 AND status='running' AND id<>$2",
            [t.product_id, id],
          )
        ).length
      )
        throw new ConflictException('У товара уже есть running-тест');
      const [p] = await em.query('SELECT nm_id FROM products WHERE id=$1', [
        t.product_id,
      ]);
      t.nm_id = p.nm_id;
      t.start_date = t.start_date || today;
      t.meta = {
        ...t.meta,
        observation_only: false,
        baseline_needed: !this.promotion.mock,
        error: null,
      };
      const v = activeVariant(t, new Date(), variants, t.meta.received);
      await this.apply(t, v, em);
      t.meta.active_variant_id = v.id;
      await em.query(
        "UPDATE ab_tests SET status='running',start_date=$1,meta=$2,updated_at=now() WHERE id=$3",
        [t.start_date, JSON.stringify(t.meta), id],
      );
      return { id, status: 'running', meta: t.meta };
    });
  }
  async tick(id: string, now = new Date()) {
    if (
      (await db.query('SELECT 1 FROM ab_plans WHERE test_id=$1', [id])).length
    )
      return this.engine.tick(id, now);
    return this.locked(id, async (t, em) => {
      if (t.status !== 'running') return { skipped: 'Тест не running' };
      if (t.end_date && moscowDate(now) > t.end_date) {
        const calc = await this.report(id, em);
        await em.query(
          'UPDATE ab_tests SET status=$1,winner_variant_id=$2 WHERE id=$3',
          [
            calc.status === 'insufficient' ? 'insufficient' : 'completed',
            calc.winner_variant_id,
            id,
          ],
        );
        return { skipped: 'Период завершён' };
      }
      if (t.strategy === 'daily') {
        const vs = await em.query(
          'SELECT * FROM ab_variants WHERE test_id=$1 ORDER BY sort_order,id',
          [id],
        );
        const next = activeVariant(t, now, vs, t.meta.received);
        if (next.id !== t.meta.active_variant_id) {
          const [p] = await em.query('SELECT nm_id FROM products WHERE id=$1', [
            t.product_id,
          ]);
          t.nm_id = p.nm_id;
          await this.apply(t, next, em);
          t.meta.active_variant_id = next.id;
          t.meta.baseline_needed = !this.promotion.mock;
          await em.query('UPDATE ab_tests SET meta=$1 WHERE id=$2', [
            JSON.stringify(t.meta),
            id,
          ]);
        }
      }
      if (
        t.meta.last_snapshot &&
        now.getTime() - Date.parse(t.meta.last_snapshot) <
          t.control_hours * 3600000
      )
        return { skipped: 'control_hours ещё не истёк' };
      // A transaction advisory lock serializes WB collection across tests and processes.
      if (
        !(
          await em.query('SELECT pg_try_advisory_xact_lock(749211) AS locked')
        )[0].locked
      )
        return { skipped: 'Сбор уже выполняется' };
      const day = moscowDate(now);
      try {
        const variants = await em.query(
          'SELECT * FROM ab_variants WHERE test_id=$1 ORDER BY sort_order,id',
          [id],
        );
        const [product] = await em.query(
          'SELECT nm_id FROM products WHERE id=$1',
          [t.product_id],
        );
        t.nm_id = product.nm_id;
        const pending = variants.find(
          (v: any) =>
            v.id === t.meta.active_variant_id &&
            v.upload_status === 'pending' &&
            v.wb_media_id,
        );
        if (pending && !this.content.mock) {
          try {
            if (await this.content.mediaStatus(pending.wb_media_id)) {
              await em.query(
                "UPDATE ab_variants SET upload_status='uploaded' WHERE id=$1",
                [pending.id],
              );
              t.meta.media_confirmed_at = now.toISOString();
              t.meta.baseline_needed = true;
            }
          } catch {
            /* Remain in observation-only mode. */
          }
        }

        if (!this.promotion.mock) {
          const [latest] = await em.query(
            "SELECT max(at) AS at FROM (SELECT (meta->>'last_attempt')::timestamptz AS at FROM ab_tests UNION ALL SELECT started_at AS at FROM sync_runs WHERE entity='fullstats' AND meta->>'requested'='true') attempts",
          );
          if (
            latest?.at &&
            now.getTime() - new Date(latest.at).getTime() <
              env.WB_FULLSTATS_COOLDOWN_SECONDS * 1000
          )
            return { skipped: 'Cooldown fullstats' };
        }
        t.meta.last_attempt = now.toISOString();
        const stats = await this.promotion.getFullstats(
          [Number(t.wb_campaign_id)],
          day,
          day,
        );
        const campaign = stats.find(
          (s) => s.advertId === Number(t.wb_campaign_id),
        );
        if (!campaign) throw new Error('Нет статистики кампании');
        let totals = { impressions: 0, clicks: 0, spend: 0, orders: 0 };
        if (this.promotion.mock) {
          const sample = (campaign.days as any[])?.[0];
          const factor = t.meta.active_variant_id === variants[0]?.id ? 1 : 1.4;
          totals = {
            impressions: Number(sample?.views ?? 1000),
            clicks: Math.round(Number(sample?.clicks ?? 50) * factor),
            spend: Number(sample?.sum ?? 0),
            orders: Number(sample?.orders ?? 0),
          };
        } else {
          for (const d of (campaign.days as any[]) || []) {
            if (String(d.date).slice(0, 10) !== day) continue;
            for (const app of d.apps || [])
              for (const nm of app.nm || []) {
                if (String(nm.nmId) !== product.nm_id) continue;
                totals.impressions += Number(nm.views || 0);
                totals.clicks += Number(nm.clicks || 0);
                totals.spend += Number(nm.sum || 0);
                totals.orders += Number(nm.orders || 0);
              }
          }
        }
        if (
          Object.values(totals).some((v) => !Number.isFinite(v) || v < 0) ||
          totals.clicks > totals.impressions
        )
          throw new Error('Некорректные счётчики WB');
        const previous = t.meta.day === day ? t.meta.cumulative : null;
        const delta = { ...totals };
        if (!this.promotion.mock) {
          if (t.meta.baseline_needed || !previous) {
            Object.assign(delta, {
              impressions: 0,
              clicks: 0,
              spend: 0,
              orders: 0,
            });
          } else
            for (const key of [
              'impressions',
              'clicks',
              'spend',
              'orders',
            ] as const) {
              delta[key] = totals[key] - previous[key];
              if (delta[key] < 0)
                throw new Error(
                  'Счётчики WB скорректированы; снимок не записан',
                );
            }
        }
        if (delta.clicks > delta.impressions)
          throw new Error('Несогласованные приращения WB');
        const active =
          variants.find((v: any) => v.id === t.meta.active_variant_id) ||
          activeVariant(t, now, variants, t.meta.received);
        await em.query(
          'INSERT INTO ab_observations(test_id,variant_id,observed_at,impressions,clicks,spend,orders,source,raw) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(test_id,variant_id,observed_at) DO NOTHING',
          [
            id,
            active.id,
            now,
            delta.impressions,
            delta.clicks,
            delta.spend,
            delta.orders,
            this.promotion.mock ? 'mock' : 'wb_delta',
            JSON.stringify({
              day,
              cumulative: totals,
              baseline: !previous,
              observation_only: !!t.meta.observation_only,
            }),
          ],
        );
        t.meta.received = {
          ...t.meta.received,
          [active.id]: (t.meta.received?.[active.id] || 0) + delta.impressions,
        };
        t.meta.last_snapshot = now.toISOString();
        t.meta.cumulative = totals;
        t.meta.day = day;
        t.meta.baseline_needed = false;
        t.meta.error = null;
        if (t.strategy === 'impressions' && !t.daily_impressions) {
          t.daily_impressions = totals.impressions || 1000;
          await em.query(
            'UPDATE ab_tests SET daily_impressions=$1 WHERE id=$2',
            [t.daily_impressions, id],
          );
        }
        const next = activeVariant(t, now, variants, t.meta.received);
        if (next.id !== active.id) {
          await this.apply(t, next, em);
          t.meta.active_variant_id = next.id;
        }
        t.meta.quotas =
          t.strategy === 'impressions'
            ? quotas(
                t.start_date,
                now,
                variants.map((v: any) => v.id),
                t.daily_impressions,
                t.meta.received,
              )
            : null;
        await em.query(
          'UPDATE ab_tests SET meta=$1,updated_at=now() WHERE id=$2',
          [JSON.stringify(t.meta), id],
        );
        return {
          recorded: true,
          variant_id: active.id,
          ...delta,
          calculation: await this.report(id, em),
        };
      } catch {
        this.logger.error(`WB collection failed for test ${id}`);
        t.meta.error =
          'Ошибка WB: снимок не записан. Проверьте кампанию, токен и лимиты.';
        await em.query(
          'UPDATE ab_tests SET meta=$1,updated_at=now() WHERE id=$2',
          [JSON.stringify(t.meta), id],
        );
        return { recorded: false, error: t.meta.error };
      }
    });
  }
  @Cron('*/1 * * * *', { timeZone: 'Europe/Moscow' }) async scheduled() {
    if (env.CRON_ENABLED !== 'true') return;
    for (const t of await db.query(
      "SELECT id FROM ab_tests WHERE status='running' ORDER BY updated_at ASC",
    )) {
      try {
        await this.tick(t.id);
      } catch {
        this.logger.error(`Tick failed for ${t.id}`);
      }
    }
  }
}
