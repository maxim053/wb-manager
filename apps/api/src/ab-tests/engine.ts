import {
  Injectable,
  Inject,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { db } from '../data-source';
import { WbContentClient } from '../wb/content.client';
import { WbError } from '../wb/transport';
import { env } from '../env';
import { addDays, PlanConfig, planResult, windowAt, nextPhoto } from './plan';
import { mkdir, readFile, writeFile } from 'fs/promises';
import path from 'path';
import { createHash, randomUUID } from 'crypto';
import sharp from 'sharp';
const root = () => path.resolve(process.env.AB_UPLOAD_DIR || '/app/uploads/ab');
const terminal = ['completed', 'stopped', 'insufficient'];
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex');
@Injectable()
export class AbEngine {
  constructor(@Inject(WbContentClient) private content: WbContentClient) {}
  async result(t: any, p: any, em = db.manager) {
    const rows = await em.query(
      `SELECT v.id,v.label,v.image_url,v.image_path,v.upload_status,COALESCE(sum(o.impressions),0)::int AS impressions,COALESCE(sum(o.clicks),0)::int AS clicks FROM ab_variants v LEFT JOIN ab_observations o ON o.variant_id=v.id WHERE v.test_id=$1 GROUP BY v.id ORDER BY v.sort_order,v.id`,
      [t.id],
    );
    const dayRows = await em.query(
      `SELECT variant_id,count(*)::int AS days FROM (SELECT variant_id,(observed_at AT TIME ZONE 'Europe/Moscow')::date FROM ab_observations WHERE test_id=$1 GROUP BY 1,2 HAVING sum(impressions)>=$2) d GROUP BY variant_id`,
      [t.id, p.config.min_impressions],
    );
    return planResult(
      rows,
      p.config,
      t.strategy,
      Object.fromEntries(dayRows.map((r: any) => [r.variant_id, r.days])),
      terminal.includes(p.status),
      p.status === 'stopped',
    );
  }
  async event(id: string, kind: string, message: string, now = new Date()) {
    await db.query(
      'INSERT INTO ab_events(test_id,kind,message,at) VALUES($1,$2,$3,$4)',
      [id, kind, message, now],
    );
  }
  private async persist(t: any, p: any) {
    const legacy =
      p.status === 'draft'
        ? 'draft'
        : p.status === 'paused'
          ? 'paused'
          : p.status === 'insufficient'
            ? 'insufficient'
            : terminal.includes(p.status)
              ? 'completed'
              : 'running';
    await db.transaction(async (em) => {
      await em.query('SELECT id FROM products WHERE id=$1 FOR UPDATE', [
        t.product_id,
      ]);
      if (
        legacy === 'running' &&
        (
          await em.query(
            "SELECT id FROM ab_tests WHERE product_id=$1 AND id<>$2 AND status='running'",
            [t.product_id, t.id],
          )
        ).length
      )
        throw new ConflictException('На товаре уже идёт другой тест');
      await em.query(
        'UPDATE ab_plans SET status=$1,state=$2,updated_at=now() WHERE test_id=$3',
        [p.status, JSON.stringify(p.state), t.id],
      );
      await em.query(
        'UPDATE ab_tests SET status=$1,updated_at=now() WHERE id=$2',
        [legacy, t.id],
      );
    });
  }
  private async lock<T>(id: string, fn: (t: any, p: any) => Promise<T>) {
    const q = db.createQueryRunner();
    await q.connect();
    let locked = false;
    try {
      locked = (
        await q.query(
          'SELECT pg_try_advisory_lock(hashtextextended($1,913)) AS ok',
          [id],
        )
      )[0].ok;
      if (!locked)
        throw new ConflictException(
          'Тест уже обрабатывается. Обновите экран через несколько секунд.',
        );
      const [p] = await db.query('SELECT * FROM ab_plans WHERE test_id=$1', [
        id,
      ]);
      const [t] = await db.query(
        'SELECT t.*,p.nm_id FROM ab_tests t JOIN products p ON p.id=t.product_id WHERE t.id=$1',
        [id],
      );
      return await fn(t, p);
    } catch (e) {
      if ((e as any).code === '23505')
        throw new ConflictException('Для этого товара уже зарезервирован тест');
      throw e;
    } finally {
      if (locked)
        await q.query('SELECT pg_advisory_unlock(hashtextextended($1,913))', [
          id,
        ]);
      await q.release();
    }
  }
  private async original(nm: string) {
    const card = await this.content.getCardByNmId(nm);
    const src = card.photos[0]?.big || card.photos[0]?.c516x688;
    if (this.content.mock) {
      const bytes = await sharp({
        create: { width: 700, height: 900, channels: 3, background: '#eeeeee' },
      })
        .webp()
        .toBuffer();
      return { bytes, src: src || '/demo/mug.svg' };
    }
    if (!src)
      throw new BadRequestException(
        'У товара нет исходной обложки для возврата',
      );
    const u = new URL(src);
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      !['.wbbasket.ru', '.wbstatic.net', '.wildberries.ru'].some((d) =>
        u.hostname.endsWith(d),
      )
    )
      throw new BadRequestException(
        'Не удалось проверить адрес исходного фото WB',
      );
    const r = await fetch(src, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok || !r.body)
      throw new BadRequestException('Не удалось сохранить исходное фото');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of r.body) {
      size += chunk.length;
      if (size > 32 * 1024 * 1024) {
        await r.body.cancel().catch(() => {});
        throw new BadRequestException('Исходное фото больше 32 МБ');
      }
      chunks.push(Buffer.from(chunk));
    }
    const bytes = await sharp(Buffer.concat(chunks), {
      limitInputPixels: 40000000,
    })
      .rotate()
      .webp()
      .toBuffer();
    return { bytes, src };
  }
  async command(id: string, action: string, body: any = {}, now = new Date()) {
    return this.lock(id, async (t, p) => {
      if (!p) throw new BadRequestException('У теста нет плана');
      if (action === 'start' || action === 'resume') {
        if (p.status !== (action === 'start' ? 'draft' : 'paused'))
          throw new ConflictException('Этот тест сейчас нельзя запустить');
        if (body?.consent !== true)
          throw new BadRequestException('Подтвердите смену и возврат обложки');
        if (!this.content.mock && env.CRON_ENABLED !== 'true')
          throw new BadRequestException('Фоновый обработчик выключен');
        const variants = await db.query(
          'SELECT * FROM ab_variants WHERE test_id=$1 ORDER BY sort_order,id',
          [id],
        );
        if (
          variants.length < 2 ||
          variants.length > 5 ||
          variants.some((v: any) => !v.image_path && !v.image_url)
        )
          throw new BadRequestException('Добавьте от 2 до 5 фотографий');
        if (t.strategy === 'impressions' && p.config.max_days < variants.length)
          throw new BadRequestException(
            'Максимум дней должен быть не меньше числа фото',
          );
        const config: PlanConfig = p.config,
          w = windowAt(config, t.strategy, variants.length, now);
        if (
          w.ended ||
          (action === 'start' &&
            (w.index > 0 ||
              (w.index === 0 &&
                new Date(now.getTime() + 3 * 3600000).getUTCHours() >=
                  config.start_hour)))
        )
          throw new BadRequestException(
            'Выберите ещё не начавшееся окно теста',
          );
        const [campaign] = await db.query(
          "SELECT c.* FROM campaigns c JOIN campaign_products cp ON cp.campaign_id=c.id WHERE c.id=$1 AND cp.product_id=$2 AND c.status='9'",
          [t.campaign_id, t.product_id],
        );
        if (!campaign)
          throw new BadRequestException(
            'Нужна активная кампания выбранного товара. Обновите сведения о кампаниях.',
          );
        if (
          (
            await db.query(
              "SELECT id FROM ab_tests WHERE product_id=$1 AND id<>$2 AND status='running'",
              [t.product_id, id],
            )
          ).length
        )
          throw new ConflictException('На товаре уже идёт другой тест');
        if (!p.state.original_path) {
          const original = await this.original(t.nm_id),
            filename = randomUUID() + '.webp';
          await mkdir(root(), { recursive: true });
          await writeFile(path.join(root(), filename), original.bytes);
          p.state = {
            ...p.state,
            original_path: filename,
            original_hash: hash(original.bytes),
            original_url: original.src,
            current_hash: hash(original.bytes),
            original_current: true,
          };
        }
        p.status = 'scheduled';
        p.state.error = null;
        p.state.baseline = null;
        p.state.pending = null;
        await this.persist(t, p);
        await db.query(
          'UPDATE ab_tests SET start_date=$1,end_date=$2 WHERE id=$3',
          [
            config.first_day,
            addDays(
              config.first_day,
              (t.strategy === 'daily' ? variants.length : config.max_days) - 1,
            ),
            id,
          ],
        );
        await this.event(
          id,
          action,
          action === 'start'
            ? 'План сохранён. Исходная обложка скопирована для возврата.'
            : 'Тест возобновлён; замеры продолжатся в доступном окне.',
          now,
        );
      } else if (['pause', 'complete', 'restore'].includes(action)) {
        if (p.status === 'draft' || terminal.includes(p.status))
          throw new ConflictException('Тест ещё не запущен или уже завершён');
        if (action === 'restore' && p.state.pending?.phase === 'sending') {
          if (body?.confirm_restore !== true)
            throw new BadRequestException(
              'Подтвердите возврат после проверки карточки WB',
            );
          p.state.pending = null;
          p.state.current_hash = null;
          p.state.original_current = false;
        }
        p.state.after_restore = action === 'pause' ? 'paused' : 'stopped';
        p.state.conclusion =
          typeof body?.conclusion === 'string'
            ? body.conclusion.slice(0, 20000)
            : p.state.conclusion;
        p.status = 'restoring';
        p.state.error = null;
        await this.persist(t, p);
        await this.event(
          id,
          action,
          'Запрошен возврат исходной обложки. Дождитесь подтверждения.',
          now,
        );
      } else throw new BadRequestException('Неизвестное действие');
      return { id, status: p.status };
    });
  }
  private async confirmed(t: any, p: any, pending: any, now: Date) {
    p.state.current_hash = pending.hash;
    p.state.active_variant_id = pending.variant_id || null;
    p.state.original_current = !pending.variant_id;
    p.state.confirmed_at = now.toISOString();
    p.state.baseline = null;
    p.state.pending = null;
    p.state.error = null;
    if (pending.variant_id)
      await db.query(
        "UPDATE ab_variants SET upload_status='uploaded' WHERE id=$1",
        [pending.variant_id],
      );
    await this.event(
      t.id,
      'media_confirmed',
      pending.variant_id
        ? 'Обложка подтверждена. Ожидается базовый снимок статистики.'
        : 'Исходная обложка возвращена.',
      now,
    );
    await this.persist(t, p);
  }
  private async apply(t: any, p: any, variant: any | null, now: Date) {
    const file =
      variant?.image_path || (!variant ? p.state.original_path : null);
    const bytes = file
      ? await readFile(path.join(root(), path.basename(file)))
      : null;
    const digest = bytes ? hash(bytes) : 'url:' + variant.image_url;
    const pending = {
      variant_id: variant?.id || null,
      hash: digest,
      requested_at: now.toISOString(),
      phase: 'sending',
      task_id: null as string | null,
    };
    if (p.state.current_hash === digest) {
      await this.confirmed(t, p, pending, now);
      return;
    }
    if (p.state.retry_at && Date.parse(p.state.retry_at) > +now) return;
    p.state.pending = pending;
    await this.persist(t, p); // durable intent before any external write
    try {
      let urls: string[] = [];
      if (!bytes) {
        const card = await this.content.getCardByNmId(t.nm_id);
        urls = [
          variant.image_url,
          ...card.photos
            .slice(1)
            .map((x) => x.big)
            .filter((x): x is string => !!x),
        ];
        if (typeof card.video === 'string') urls.push(card.video);
      }
      const result = await this.content.saveMedia({
        nmId: t.nm_id,
        urls,
        file: bytes || undefined,
      });
      p.state.retry_at = null;
      if (result.updated) await this.confirmed(t, p, pending, now);
      else {
        pending.phase = 'accepted';
        pending.task_id = result.media_id || null;
        await this.persist(t, p);
        await this.event(
          t.id,
          'media_pending',
          'WB принял фото, ожидается подтверждение.',
          now,
        );
      }
    } catch (e) {
      if (e instanceof WbError && e.code === 'WB_RATE_LIMIT') {
        p.state.pending = null;
        p.state.retry_at = new Date(
          e.retryAt ?? +now + env.WB_MEDIA_COOLDOWN_SECONDS * 1000,
        ).toISOString();
        await this.event(
          t.id,
          'media_wait',
          'Ожидается разрешённое время загрузки WB.',
          now,
        );
      } else {
        p.status = 'needs_review';
        p.state.error =
          'Загрузка не подтверждена. Проверьте WB и верните исходную обложку.';
        if (e instanceof WbError && ['WB_AUTH', 'WB_REQUEST'].includes(e.code))
          p.state.pending = null;
        else {
          p.state.original_current = false;
          p.state.current_hash = null;
        }
        await this.event(t.id, 'media_error', p.state.error, now);
      }
      await this.persist(t, p);
    }
  }
  private async restore(t: any, p: any, now: Date) {
    if (!p.state.original_current) {
      await this.apply(t, p, null, now);
      return;
    }
    p.status = p.state.after_restore || 'scheduled';
    p.state.after_restore = null;
    p.state.baseline = null;
    p.state.active_variant_id = null;
    if (p.status === 'finish') p.status = 'completed';
    if (terminal.includes(p.status)) {
      const result = await this.result(t, p);
      if (p.status === 'completed' && result.status === 'insufficient')
        p.status = 'insufficient';
      await db.query(
        'UPDATE ab_tests SET winner_variant_id=$1,conclusion=COALESCE($2,conclusion) WHERE id=$3',
        [result.winner_variant_id, p.state.conclusion || null, t.id],
      );
      await this.event(t.id, 'finished', result.reason, now);
    }
    await this.persist(t, p);
  }
  private async snapshot(t: any, p: any, now: Date, count: number) {
    const [cached] = await db.query(
      'SELECT * FROM campaign_stats WHERE campaign_id=$1 AND date_from<=$2 AND date_to>=$2 ORDER BY synced_at DESC LIMIT 1',
      [t.campaign_id, windowAt(p.config, t.strategy, count, now).day],
    );
    if (!cached) return;
    const stamp = new Date(cached.synced_at).toISOString();
    if (
      stamp === p.state.last_sample ||
      Date.parse(stamp) < Date.parse(p.state.confirmed_at) ||
      +now - Date.parse(stamp) > 2 * 3600000 ||
      Date.parse(stamp) > +now
    )
      return;
    const w = windowAt(p.config, t.strategy, count, new Date(stamp));
    if (!w.inside) return;
    const totals = { impressions: 0, clicks: 0, spend: 0, orders: 0 };
    let found = false;
    for (const d of cached.raw.days || [])
      if (String(d.date).slice(0, 10) === w.day)
        for (const app of d.apps || [])
          for (const nm of app.nm || [])
            if (String(nm.nmId) === t.nm_id) {
              found = true;
              totals.impressions += Number(nm.views || 0);
              totals.clicks += Number(nm.clicks || 0);
              totals.spend += Number(nm.sum || 0);
              totals.orders += Number(nm.orders || 0);
            }
    if (!found) return;
    if (
      Object.values(totals).some((v) => !Number.isFinite(v) || v < 0) ||
      totals.clicks > totals.impressions
    )
      throw new Error('Invalid counters');
    const previous = p.state.baseline,
      delta = { ...totals };
    const same =
      previous &&
      previous.day === w.day &&
      previous.variant_id === p.state.active_variant_id &&
      Date.parse(stamp) - Date.parse(previous.at) <= 2 * 3600000;
    let valid = !!same;
    if (same) {
      for (const key of ['impressions', 'clicks', 'spend', 'orders'] as const) {
        delta[key] -= previous.totals[key];
        if (delta[key] < 0) valid = false;
      }
      if (delta.clicks > delta.impressions) valid = false;
    }
    await db.transaction(async (em) => {
      if (valid)
        await em.query(
          `INSERT INTO ab_observations(test_id,variant_id,observed_at,impressions,clicks,spend,orders,source,raw) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
          [
            t.id,
            p.state.active_variant_id,
            stamp,
            delta.impressions,
            delta.clicks,
            delta.spend,
            delta.orders,
            this.content.mock ? 'mock' : 'wb_delta',
            JSON.stringify({ day: w.day, cumulative: totals }),
          ],
        );
      p.state.baseline = {
        day: w.day,
        variant_id: p.state.active_variant_id,
        at: stamp,
        totals,
      };
      p.state.last_sample = stamp;
      await em.query('UPDATE ab_plans SET state=$1 WHERE test_id=$2', [
        JSON.stringify(p.state),
        t.id,
      ]);
      await em.query(
        'INSERT INTO ab_events(test_id,kind,message,at) VALUES($1,$2,$3,$4)',
        [
          t.id,
          valid ? 'snapshot' : 'baseline',
          valid
            ? `Замер: ${delta.impressions} показов, ${delta.clicks} кликов.`
            : same
              ? 'Счётчики скорректированы. Базовый снимок обновлён без начисления показов.'
              : 'Сохранён базовый снимок; следующий замер даст приращение.',
          now,
        ],
      );
    });
  }
  async tick(id: string, now = new Date()) {
    return this.lock(id, async (t, p) => {
      if (
        !p ||
        p.status === 'draft' ||
        p.status === 'paused' ||
        terminal.includes(p.status)
      )
        return { skipped: 'Тест не требует обработки' };
      try {
        if (p.state.pending) {
          const pending = p.state.pending;
          if (pending.phase === 'sending') {
            p.state.current_hash = null;
            p.state.original_current = false;
            p.status = 'needs_review';
            p.state.error =
              'Процесс прервался во время загрузки. Нужна проверка карточки WB.';
            await this.persist(t, p);
            return { skipped: p.state.error };
          }
          if (pending.task_id) {
            let confirmed = false;
            try {
              confirmed = await this.content.mediaStatus(pending.task_id);
            } catch {
              /* pending is retained, no duplicate upload */
            }
            if (!confirmed) {
              if (+now - Date.parse(pending.requested_at) > 3600000) {
                p.status = 'needs_review';
                p.state.error =
                  'WB не подтвердил загрузку за час. Проверьте карточку.';
                await this.persist(t, p);
              }
              return { skipped: 'Ожидается подтверждение WB' };
            }
            await this.confirmed(t, p, pending, now);
          }
        }
        if (p.status === 'needs_review') return { skipped: p.state.error };
        if (p.status === 'restoring') {
          await this.restore(t, p, now);
          return { status: p.status };
        }
        const vs = await db.query(
          'SELECT * FROM ab_variants WHERE test_id=$1 ORDER BY sort_order,id',
          [id],
        );
        const w = windowAt(p.config, t.strategy, vs.length, now);
        if (!w.inside) {
          if (w.ended || !p.state.original_current) {
            p.status = 'restoring';
            p.state.after_restore = w.ended ? 'finish' : 'scheduled';
            p.state.baseline = null;
            await this.persist(t, p);
            await this.restore(t, p, now);
          }
          return { status: p.status };
        }
        if (p.state.active_variant_id && !p.state.original_current)
          await this.snapshot(t, p, now, vs.length);
        const totals = await this.result(t, p),
          received = Object.fromEntries(
            totals.variants.map((v: any) => [v.id, v.impressions]),
          );
        if (
          t.strategy === 'impressions' &&
          totals.variants.every(
            (v: any) =>
              v.impressions >=
                Math.max(
                  p.config.min_impressions,
                  p.config.daily_impressions,
                ) && v.measured_days >= 2,
          )
        ) {
          p.status = 'restoring';
          p.state.after_restore = 'finish';
          await this.persist(t, p);
          await this.restore(t, p, now);
          return { status: p.status };
        }
        const todayRows = await db.query(
          "SELECT variant_id,COALESCE(sum(impressions),0)::int AS impressions FROM ab_observations WHERE test_id=$1 AND (observed_at AT TIME ZONE 'Europe/Moscow')::date=$2 GROUP BY variant_id",
          [id, w.day],
        );
        const next = nextPhoto(
          p.config,
          t.strategy,
          vs.map((v: any) => v.id),
          now,
          received,
          Object.fromEntries(
            totals.variants.map((v: any) => [v.id, v.measured_days]),
          ),
          Object.fromEntries(
            todayRows.map((v: any) => [v.variant_id, v.impressions]),
          ),
        );
        if (!next) {
          p.status = 'restoring';
          p.state.after_restore = 'scheduled';
          await this.persist(t, p);
          await this.restore(t, p, now);
          return { status: p.status };
        }
        p.status = 'running';
        if (next !== p.state.active_variant_id || p.state.original_current)
          await this.apply(
            t,
            p,
            vs.find((v: any) => v.id === next),
            now,
          );
        else await this.persist(t, p);
        return { status: p.status };
      } catch {
        p.status = 'needs_review';
        p.state.error =
          'Обработка приостановлена. Проверьте подключение WB и журнал перед продолжением.';
        await this.persist(t, p);
        await this.event(id, 'error', p.state.error, now);
        return { error: p.state.error };
      }
    });
  }
}
