import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { z } from 'zod';
import { createHash, randomUUID } from 'crypto';
import { mkdir, readFile, writeFile, unlink } from 'fs/promises';
import path from 'path';
import { db } from '../data-source';
import { parse } from '../ab-tests/schema';
import { nmIdSchema } from '../wb/content.client';
import {
  preview,
  readRows,
  importRows,
  aliases,
  MAX_FILE,
  dateValue,
  numericFields,
} from './parser';
import { analyze } from './analysis';
import { selectCandidates } from './selection';
export const root = path.resolve(
  process.env.CARD_COMPARE_UPLOAD_DIR || '/app/uploads/card-compare',
);
export const statuses = [
  'prepare_a',
  'changes_planned',
  'changes_made',
  'observing',
  'ready_for_b',
  'completed',
  'insufficient',
] as const;
const text = z.string().max(20000).nullable().optional();
const date = z
  .string()
  .refine((v) => dateValue(v) === v, 'Дата YYYY-MM-DD')
  .nullable()
  .optional();
const competitor = z
  .object({
    nm_id: nmIdSchema,
    name: z.string().max(500).nullable().optional(),
    brand: z.string().max(255).nullable().optional(),
    url: z
      .url()
      .refine((v) => v.startsWith('https://'))
      .nullable()
      .optional(),
    kind: z.enum(['direct', 'indirect']).default('direct'),
  })
  .strict();
const fields = {
  name: z.string().trim().min(1).max(255),
  legal_entity: z.string().max(255).nullable().optional(),
  goal: text,
  changes: text,
  change_date: date,
  period_a_from: date,
  period_a_to: date,
  period_b_from: date,
  period_b_to: date,
  point_a: z.record(z.string(), z.unknown()).nullable().optional(),
  point_b: z.record(z.string(), z.unknown()).nullable().optional(),
  status: z.enum(statuses).optional(),
  conclusion: text,
  next_step: text,
};
function periods(c: any) {
  for (const side of ['a', 'b']) {
    const from = c[`period_${side}_from`],
      to = c[`period_${side}_to`];
    if (from && to && dateValue(from)! > dateValue(to)!)
      throw new BadRequestException('Начало периода позже окончания');
  }
}
@Injectable()
export class CardCompareService {
  async case(id: string, em = db.manager, lock = false) {
    const [c] = await em.query(
      'SELECT *,change_date::text,period_a_from::text,period_a_to::text,period_b_from::text,period_b_to::text FROM card_compare_cases WHERE id=$1' +
        (lock ? ' FOR UPDATE' : ''),
      [id],
    );
    if (!c) throw new NotFoundException('Кейс не найден');
    return c;
  }
  async list(query: unknown) {
    const q = parse(
      z.object({
        search: z.string().max(500).default(''),
        status: z.enum(statuses).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
      query,
    );
    const args = [
      '%' + q.search.replace(/[\\%_]/g, '\\$&') + '%',
      q.status ?? null,
    ];
    const where =
      ' WHERE (c.name ILIKE $1 OR c.nm_id ILIKE $1 OR p.name ILIKE $1) AND ($2::text IS NULL OR c.status::text=$2)';
    const from =
      ' FROM card_compare_cases c LEFT JOIN products p ON p.id=c.product_id';
    const [{ count }] = await db.query('SELECT count(*)' + from + where, args);
    const items = await db.query(
      'SELECT c.*,p.name AS product_name' +
        from +
        where +
        ' ORDER BY c.updated_at DESC,c.id LIMIT $3 OFFSET $4',
      [...args, q.limit, (q.page - 1) * q.limit],
    );
    return { items, total: Number(count), page: q.page, limit: q.limit };
  }
  async create(body: unknown, uid: string) {
    const d = parse(
      z
        .object({
          ...fields,
          product_id: z.uuid().nullable().optional(),
          nm_id: nmIdSchema.nullable().optional(),
          competitors: z.array(competitor).max(100).default([]),
        })
        .strict(),
      body,
    );
    periods(d);
    return db.transaction(async (em) => {
      let p: any;
      if (d.product_id) {
        [p] = await em.query('SELECT * FROM products WHERE id=$1', [
          d.product_id,
        ]);
        if (!p) throw new BadRequestException('Товар не найден');
        if (d.nm_id && d.nm_id !== p.nm_id)
          throw new BadRequestException('nm_id не соответствует товару');
      }
      const nm = p?.nm_id ?? d.nm_id;
      if (!nm)
        throw new BadRequestException('Выберите товар или задайте nm_id');
      if (
        new Set(d.competitors.map((c) => c.nm_id)).size !==
          d.competitors.length ||
        d.competitors.some((c) => c.nm_id === nm)
      )
        throw new BadRequestException(
          'Конкуренты должны иметь разные артикулы и отличаться от товара',
        );
      const data: any = {
        ...d,
        nm_id: nm,
        product_id: p?.id ?? null,
        vendor_code: p?.vendor_code ?? null,
        created_by: uid,
      };
      delete data.competitors;
      const keys = Object.keys(data);
      const [c] = await em.query(
        `INSERT INTO card_compare_cases(${keys.join(',')}) VALUES(${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`,
        keys.map((k) =>
          ['point_a', 'point_b'].includes(k)
            ? JSON.stringify(data[k])
            : data[k],
        ),
      );
      for (const comp of d.competitors)
        await this.insertCompetitor(c.id, comp, em);
      return c;
    });
  }
  async update(id: string, body: unknown) {
    const d = parse(z.object(fields).partial().strict(), body);
    return db.transaction(async (em) => {
      const c = await this.case(id, em, true);
      periods({ ...c, ...d });
      const keys = Object.keys(d);
      if (!keys.length) return c;
      const [[updated]] = await em.query(
        `UPDATE card_compare_cases SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(',')},updated_at=now() WHERE id=$${keys.length + 1} RETURNING *`,
        [
          ...keys.map((k) =>
            ['point_a', 'point_b'].includes(k)
              ? JSON.stringify((d as any)[k])
              : (d as any)[k],
          ),
          id,
        ],
      );
      return updated;
    });
  }
  async detail(id: string) {
    const c = await this.case(id);
    const competitors = await db.query(
      'SELECT * FROM card_compare_competitors WHERE case_id=$1 ORDER BY created_at,id',
      [id],
    );
    const files = await db.query(
      'SELECT *,period_from::text,period_to::text FROM card_compare_files WHERE case_id=$1 ORDER BY uploaded_at DESC,id',
      [id],
    );
    const items = await db.query(
      'SELECT * FROM card_compare_items WHERE case_id=$1 ORDER BY created_at,id',
      [id],
    );
    return {
      ...c,
      competitors,
      files,
      items,
      calculation: analyze(c, items, competitors, files),
    };
  }
  private async insertCompetitor(id: string, d: any, em = db.manager) {
    const [r] = await em.query(
      'INSERT INTO card_compare_competitors(case_id,nm_id,name,brand,url,kind) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',
      [
        id,
        d.nm_id,
        d.name ?? null,
        d.brand ?? null,
        d.url ?? `https://www.wildberries.ru/catalog/${d.nm_id}/detail.aspx`,
        d.kind,
      ],
    );
    return r;
  }
  async addCompetitor(id: string, body: unknown) {
    const d = parse(competitor, body);
    const c = await this.case(id);
    if (c.nm_id === d.nm_id)
      throw new BadRequestException('Собственный товар не конкурент');
    try {
      return await this.insertCompetitor(id, d);
    } catch (e) {
      if ((e as any).code === '23505')
        throw new ConflictException('Конкурент уже добавлен');
      throw e;
    }
  }
  async exclude(id: string, cid: string, body: unknown, remove = false) {
    await this.case(id);
    const d = parse(
      z
        .object({
          is_excluded: z.boolean().default(true),
          exclude_reason: z.string().trim().min(1).max(2000).optional(),
        })
        .strict(),
      body,
    );
    if ((remove || d.is_excluded) && !d.exclude_reason)
      throw new BadRequestException('Укажите причину исключения');
    const [[r]] = await db.query(
      'UPDATE card_compare_competitors SET is_excluded=$1,exclude_reason=$2 WHERE id=$3 AND case_id=$4 RETURNING *',
      [remove || d.is_excluded, d.exclude_reason ?? null, cid, id],
    );
    if (!r) throw new NotFoundException('Конкурент не найден');
    return r;
  }
  async upload(id: string, file: any, uid: string) {
    await this.case(id);
    if (!file?.buffer || !file.size || file.size > MAX_FILE)
      throw new BadRequestException('Нужен файл до 10 МБ');
    const original = path
      .basename(file.originalname.replace(/\\/g, '/'))
      .slice(0, 500);
    if (!/\.(xlsx|csv|zip)$/i.test(original))
      throw new BadRequestException('Поддерживаются XLSX, CSV и ZIP');
    const hash = createHash('sha256').update(file.buffer).digest('hex');
    let written: string | undefined;
    try {
      return await db.transaction(async (em) => {
        await this.case(id, em, true);
        const [existing] = await em.query(
          'SELECT * FROM card_compare_files WHERE case_id=$1 AND content_hash=$2',
          [id, hash],
        );
        if (existing) return { ...existing, duplicate: true };
        const fid = randomUUID();
        const safe = original.replace(/[^\p{L}\p{N}._-]/gu, '_').slice(-50);
        const stored = path.join(root, id, `${fid}_${safe}`);
        await mkdir(path.dirname(stored), { recursive: true });
        await writeFile(stored, file.buffer, { flag: 'wx' });
        written = stored;
        let meta: any,
          status = 'pending',
          error = null;
        try {
          meta = await preview(file.buffer, original);
          status = meta.status;
        } catch (e) {
          status = 'failed';
          error = (e as Error).message.slice(0, 500);
          meta = {};
        }
        const [f] = await em.query(
          'INSERT INTO card_compare_files(id,case_id,original_name,stored_path,mime,size_bytes,content_hash,parsed_status,parsed_meta,error,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *',
          [
            fid,
            id,
            original,
            stored,
            file.mimetype?.slice(0, 128) || null,
            file.size,
            hash,
            status,
            JSON.stringify(meta),
            error,
            uid,
          ],
        );
        return f;
      });
    } catch (e) {
      if (written) await unlink(written).catch(() => {});
      throw e;
    }
  }
  async confirm(id: string, fid: string, body: unknown) {
    const d = parse(
      z
        .object({
          side: z.enum(['a', 'b']),
          mapping: z.record(z.string(), z.number().int().min(0).max(99)),
          header_row: z.number().int().min(0).max(9999).default(0),
          header_depth: z.number().int().min(1).max(3).default(1),
          period_from: date,
          period_to: date,
        })
        .strict(),
      body,
    );
    if (
      d.mapping.nm_id === undefined ||
      Object.keys(d.mapping).some((k) => !Object.hasOwn(aliases, k)) ||
      new Set(Object.values(d.mapping)).size !== Object.values(d.mapping).length
    )
      throw new BadRequestException(
        'Задайте уникальные колонки, включая nm_id',
      );
    return db.transaction(async (em) => {
      const c = await this.case(id, em, true);
      const [f] = await em.query(
        'SELECT * FROM card_compare_files WHERE id=$1 AND case_id=$2 FOR UPDATE',
        [fid, id],
      );
      if (!f) throw new NotFoundException('Файл не найден');
      const from = d.period_from ?? c[`period_${d.side}_from`],
        to = d.period_to ?? c[`period_${d.side}_to`];
      if (from && to && from > to)
        throw new BadRequestException('Начало периода позже окончания');
      let parsed;
      try {
        const rows = await readRows(
          await readFile(f.stored_path),
          f.original_name,
        );
        parsed = importRows(rows, d.mapping, d.header_row, d.header_depth);
      } catch (e) {
        throw new BadRequestException((e as Error).message);
      }
      if (!parsed.items.length)
        throw new BadRequestException(
          'Не найдено строк с корректным nm_id. Проверьте сопоставление',
        );
      await em.query('DELETE FROM card_compare_items WHERE file_id=$1', [fid]);
      const columns = ['nm_id', ...numericFields, 'raw'];
      for (const item of parsed.items)
        await em.query(
          `INSERT INTO card_compare_items(case_id,file_id,side,${columns.join(',')}) VALUES($1,$2,$3,${columns.map((_, i) => '$' + (i + 4)).join(',')})`,
          [
            id,
            fid,
            d.side,
            ...columns.map((k) =>
              k === 'raw' ? JSON.stringify(item[k]) : item[k],
            ),
          ],
        );
      const meta = {
        ...f.parsed_meta,
        mapping: d.mapping,
        header_row: d.header_row,
        header_depth: d.header_depth,
        side: d.side,
        imported: parsed.items.length,
        warnings: parsed.warnings.slice(0, 50),
      };
      const [[result]] = await em.query(
        'UPDATE card_compare_files SET parsed_status=$1,parsed_meta=$2,error=NULL,period_from=$3,period_to=$4 WHERE id=$5 RETURNING *',
        [
          parsed.warnings.length ? 'partial' : 'parsed',
          JSON.stringify(meta),
          from ?? null,
          to ?? null,
          fid,
        ],
      );
      return result;
    });
  }
  async deleteFile(id: string, fid: string) {
    const f = await db.transaction(async (em) => {
      await this.case(id, em, true);
      const [f] = await em.query(
        'SELECT * FROM card_compare_files WHERE id=$1 AND case_id=$2',
        [fid, id],
      );
      if (!f) throw new NotFoundException('Файл не найден');
      await em.query('DELETE FROM card_compare_items WHERE file_id=$1', [fid]);
      await em.query('DELETE FROM card_compare_files WHERE id=$1', [fid]);
      return f;
    });
    await unlink(f.stored_path).catch(() => {});
    return { deleted: true };
  }
  async selection(id: string) {
    const c = await this.case(id);
    const [own] = await db.query('SELECT * FROM products WHERE nm_id=$1', [
      c.nm_id,
    ]);
    const candidates = await db.query('SELECT * FROM products ORDER BY nm_id');
    const done = await db.query(
      "SELECT co.nm_id FROM card_compare_competitors co JOIN card_compare_cases c ON c.id=co.case_id WHERE c.status='completed' AND NOT co.is_excluded UNION SELECT nm_id FROM card_compare_cases WHERE status='completed'",
    );
    return selectCandidates(
      own ?? { nm_id: c.nm_id, name: c.name },
      candidates,
      done.map((x: any) => x.nm_id),
    );
  }
}
