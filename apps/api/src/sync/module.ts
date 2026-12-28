import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Inject,
  Module,
  HttpCode,
} from '@nestjs/common';
import { z } from 'zod';
import { db } from '../data-source';
import { RequirePermission } from '../security';
import { parse } from '../ab-tests/schema';
import { WbModule } from '../wb/wb.module';
import { SyncService } from './service';
const entity = z.enum(['products', 'campaigns', 'fullstats']);
@Controller('sync')
class SyncController {
  constructor(@Inject(SyncService) private sync: SyncService) {}
  @Post(':entity') @HttpCode(200) @RequirePermission('settings', 'edit') run(
    @Param('entity') value: string,
  ) {
    return this.sync.run(parse(entity, value));
  }
  @Get('runs') @RequirePermission('products', 'view') runs(
    @Query() query: unknown,
  ) {
    const q = parse(
      z.object({
        entity: entity.optional(),
        limit: z.coerce.number().int().min(1).max(100).default(10),
      }),
      query,
    );
    return db.query(
      `SELECT r.*, (SELECT to_jsonb(s) FROM sync_runs s WHERE s.entity=r.entity AND s.status='success' ORDER BY s.started_at DESC,s.id DESC LIMIT 1) AS last_success FROM sync_runs r WHERE ($1::text IS NULL OR r.entity::text=$1) ORDER BY r.started_at DESC,r.id DESC LIMIT $2`,
      [q.entity ?? null, q.limit],
    );
  }
}
@Module({
  imports: [WbModule],
  providers: [SyncService],
  controllers: [SyncController],
  exports: [SyncService],
})
export class SyncModule {}
