import {
  Controller,
  Get,
  Param,
  Query,
  Module,
  ParseUUIDPipe,
  NotFoundException,
} from '@nestjs/common';
import { z } from 'zod';
import { db } from '../data-source';
import { RequirePermission } from '../security';
import { parse } from '../ab-tests/schema';
@Controller('campaigns')
@RequirePermission('products', 'view')
class CampaignsController {
  @Get() async list(@Query() query: unknown) {
    const q = parse(
      z.object({
        search: z.string().max(500).default(''),
        status: z.string().max(64).optional(),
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
      ' WHERE (c.wb_campaign_id ILIKE $1 OR c.name ILIKE $1) AND ($2::text IS NULL OR c.status=$2)';
    const [{ count }] = await db.query(
      'SELECT count(*) FROM campaigns c' + where,
      args,
    );
    const items = await db.query(
      'SELECT c.*,(SELECT count(*)::int FROM campaign_products cp WHERE cp.campaign_id=c.id) AS product_count FROM campaigns c' +
        where +
        ' ORDER BY c.created_at DESC,c.id LIMIT $3 OFFSET $4',
      [...args, q.limit, (q.page - 1) * q.limit],
    );
    return { items, total: Number(count), page: q.page, limit: q.limit };
  }
  @Get(':id') async detail(@Param('id', ParseUUIDPipe) id: string) {
    const [c] = await db.query('SELECT * FROM campaigns WHERE id=$1', [id]);
    if (!c) throw new NotFoundException('Кампания не найдена');
    return {
      ...c,
      products: await db.query(
        'SELECT p.* FROM products p JOIN campaign_products cp ON cp.product_id=p.id WHERE cp.campaign_id=$1 ORDER BY p.nm_id',
        [id],
      ),
      stats: await db.query(
        'SELECT * FROM campaign_stats WHERE campaign_id=$1 ORDER BY synced_at DESC LIMIT 10',
        [id],
      ),
    };
  }
}
@Module({ controllers: [CampaignsController] })
export class CampaignsModule {}
