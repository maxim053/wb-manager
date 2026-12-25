import {
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  Inject,
  Module,
  ParseUUIDPipe,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { db } from '../data-source';
import { RequirePermission, Roles } from '../security';
import { WbContentClient, nmIdSchema, WbCard } from '../wb/content.client';
import { WbModule } from '../wb/wb.module';
import { WbError } from '../wb/transport';
export function productValues(c: WbCard) {
  return [
    String(c.nmID),
    c.vendorCode ?? null,
    c.title ?? null,
    c.brand ?? null,
    JSON.stringify(
      c.photos
        .map((p) => p.big || p.c516x688 || p.square)
        .filter(
          (p): p is string =>
            !!p && (p.startsWith('/demo/') || p.startsWith('https://')),
        ),
    ),
    `https://www.wildberries.ru/catalog/${c.nmID}/detail.aspx`,
    JSON.stringify(c),
  ];
}
export const insertProductSql =
  'INSERT INTO products(nm_id,vendor_code,name,brand,photos,wb_url,raw,fetched_at) VALUES($1,$2,$3,$4,$5,$6,$7,now())';
function parse<T>(s: z.ZodType<T>, v: unknown) {
  const r = s.safeParse(v);
  if (!r.success) throw new BadRequestException('Проверьте параметры запроса');
  return r.data;
}
@Controller('products')
export class ProductsController {
  constructor(@Inject(WbContentClient) private wb: WbContentClient) {}
  @Get() @RequirePermission('products', 'view') async list(
    @Query() query: unknown,
  ) {
    const q = parse(
      z.object({
        search: z.string().max(500).default(''),
        source: z.enum(['wb', 'manual']).optional(),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
      query,
    );
    const pattern = '%' + q.search.replace(/[\\%_]/g, '\\$&') + '%';
    const where =
      ' WHERE (nm_id ILIKE $1 OR vendor_code ILIKE $1 OR name ILIKE $1) AND ($2::text IS NULL OR source::text=$2)';
    const [{ count }] = await db.query(
      'SELECT count(*) FROM products' + where,
      [pattern, q.source ?? null],
    );
    const items = await db.query(
      'SELECT * FROM products' +
        where +
        ' ORDER BY created_at DESC,id LIMIT $3 OFFSET $4',
      [pattern, q.source ?? null, q.limit, (q.page - 1) * q.limit],
    );
    return { items, total: Number(count), page: q.page, limit: q.limit };
  }
  @Get(':id') @RequirePermission('products', 'view') async get(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const [p] = await db.query('SELECT * FROM products WHERE id=$1', [id]);
    if (!p) throw new NotFoundException('Товар не найден');
    return p;
  }
  private async card(nm: string) {
    try {
      return await this.wb.getCardByNmId(nm);
    } catch (e) {
      if (e instanceof WbError)
        throw new HttpException(
          { code: e.code, message: e.message },
          e.code === 'WB_NOT_FOUND'
            ? 404
            : e.code === 'WB_UNAVAILABLE' || e.code === 'WB_RATE_LIMIT'
              ? 503
              : 502,
        );
      throw e;
    }
  }
  @Post() @Roles('admin') @RequirePermission('products', 'edit') async create(
    @Body() body: unknown,
  ) {
    const { nm_id } = parse(z.object({ nm_id: nmIdSchema }).strict(), body);
    if (
      (await db.query('SELECT id FROM products WHERE nm_id=$1', [nm_id])).length
    )
      throw new ConflictException(
        'Товар уже добавлен. Используйте «Обновить».',
      );
    const card = await this.card(nm_id);
    try {
      const [p] = await db.query(
        insertProductSql
          .replace('fetched_at)', 'fetched_at,source)')
          .replace('now())', "now(),'manual')") + ' RETURNING *',
        productValues(card),
      );
      return p;
    } catch (e) {
      if ((e as { code: string }).code === '23505')
        throw new ConflictException(
          'Товар уже добавлен. Используйте «Обновить».',
        );
      throw e;
    }
  }
  @Post(':id/refresh') @RequirePermission('products', 'edit') async refresh(
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const p = await this.get(id);
    const c = await this.card(p.nm_id);
    const [[updated]] = await db.query(
      'UPDATE products SET nm_id=$1,vendor_code=$2,name=$3,brand=$4,photos=$5,wb_url=$6,raw=$7,fetched_at=now(),updated_at=now() WHERE id=$8 RETURNING *',
      [...productValues(c), id],
    );
    return updated;
  }
}
@Module({ imports: [WbModule], controllers: [ProductsController] })
export class ProductsModule {}
