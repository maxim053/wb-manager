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
      'SELECT * FROM sync_runs WHERE ($1::text IS NULL OR entity::text=$1) ORDER BY started_at DESC LIMIT $2',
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
