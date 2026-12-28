import { Injectable, Inject, ConflictException, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { db } from '../data-source';
import { WbContentClient, CardsFilter } from '../wb/content.client';
import { WbPromotionClient } from '../wb/promotion.client';
import { insertProductSql, productValues } from '../products/products';
import { env } from '../env';
import { moscowDate } from '../ab-tests/rotation';
export type Entity = 'products' | 'campaigns' | 'fullstats';
@Injectable()
export class SyncService {
  private logger = new Logger('Sync');
  constructor(
    @Inject(WbContentClient) private content: WbContentClient,
    @Inject(WbPromotionClient) private promotion: WbPromotionClient,
  ) {}
  runProducts() {
    return this.run('products');
  }
  runCampaigns() {
    return this.run('campaigns');
  }
  runFullstats() {
    return this.run('fullstats');
  }
  async run(entity: Entity) {
    const q = db.createQueryRunner();
    await q.connect();
    const key = { products: 749220, campaigns: 749221, fullstats: 749222 }[
      entity
    ];
    let locked = false,
      statsLock = false,
      run: any;
    let fetched = 0,
      upserted = 0;
    try {
      locked = (
        await q.query('SELECT pg_try_advisory_lock($1) AS ok', [key])
      )[0].ok;
      if (!locked) throw new ConflictException('Синхронизация уже выполняется');
      // The session lock has no owner now: rows left by a crashed process can be closed safely.
      await q.query(
        "UPDATE sync_runs SET status='failed',finished_at=now(),error='Процесс завершился до окончания синхронизации' WHERE entity=$1 AND status='running'",
        [entity],
      );
      [run] = await q.query(
        'INSERT INTO sync_runs(entity,meta) VALUES($1,$2) RETURNING *',
        [
          entity,
          JSON.stringify({
            mock:
              entity === 'products' ? this.content.mock : this.promotion.mock,
          }),
        ],
      );
      if (entity === 'products') {
        let cursor: CardsFilter['cursor'];
        const seen = new Set<string>();
        const cards = new Map<string, any>();
        for (let page = 0; page < 10000; page++) {
          const result = await this.content.getCardsList({
            limit: 100,
            cursor,
          });
          fetched += result.cards.length;
          for (const c of result.cards) cards.set(String(c.nmID), c);
          if (result.cards.length < 100) break;
          const next = result.cursor;
          if (
            !next ||
            next.nmID === undefined ||
            (!this.content.mock && !next.updatedAt) ||
            seen.has(JSON.stringify(next))
          )
            throw new Error('Invalid WB cursor');
          seen.add(JSON.stringify(next));
          cursor = { nmID: next.nmID, updatedAt: next.updatedAt };
          if (page === 9999) throw new Error('Too many pages');
        }
        await q.startTransaction();
        for (const card of cards.values()) {
          await q.query(
            insertProductSql +
              " ON CONFLICT(nm_id) DO UPDATE SET vendor_code=excluded.vendor_code,name=excluded.name,brand=excluded.brand,photos=excluded.photos,wb_url=excluded.wb_url,raw=excluded.raw,fetched_at=excluded.fetched_at,source='wb',updated_at=now()",
            productValues(card),
          );
          upserted++;
        }
        await this.linkKnown(q);
        await q.commitTransaction();
      } else if (entity === 'campaigns') {
        const result = await this.promotion.getCampaigns();
        await q.startTransaction();
        for (const group of result.adverts)
          for (const item of group.advert_list) {
            fetched++;
            await q.query(
              `INSERT INTO campaigns(wb_campaign_id,name,type,status,payment_type,daily_budget,raw,synced_at) VALUES($1,$2,$3,$4,$5,$6,$7,now()) ON CONFLICT(wb_campaign_id) DO UPDATE SET name=COALESCE(excluded.name,campaigns.name),type=excluded.type,status=excluded.status,payment_type=COALESCE(excluded.payment_type,campaigns.payment_type),daily_budget=COALESCE(excluded.daily_budget,campaigns.daily_budget),raw=COALESCE(campaigns.raw,'{}'::jsonb)||excluded.raw,synced_at=now(),updated_at=now()`,
              [
                String(item.advertId),
                item.name ?? null,
                String(group.type),
                String(group.status),
                item.payment_type ?? null,
                item.daily_budget ?? null,
                JSON.stringify(item),
              ],
            );
            upserted++;
          }
        await this.linkKnown(q);
        await q.commitTransaction();
        // Refresh one metadata batch per permitted interval; keep existing links on failure.
        try {
          const pending = await q.query(
            "SELECT wb_campaign_id FROM campaigns WHERE status='9' ORDER BY raw->>'details_at' NULLS FIRST,wb_campaign_id LIMIT 50",
          );
          if (pending.length) {
            const details = await this.promotion.getCampaignDetails(
              pending.map((c: any) => Number(c.wb_campaign_id)),
            );
            await q.startTransaction();
            for (const c of details)
              await q.query(
                "UPDATE campaigns SET name=$1,status=$2,payment_type=$3,raw=COALESCE(raw,'{}'::jsonb)||$4::jsonb WHERE wb_campaign_id=$5",
                [
                  c.settings.name,
                  String(c.status),
                  c.settings.paymentType,
                  JSON.stringify({
                    nm_ids: c.nms.map((n) => n.nmId),
                    details_at: new Date().toISOString(),
                  }),
                  String(c.advertId),
                ],
              );
            await this.linkKnown(q);
            await q.commitTransaction();
          }
        } catch {
          if (q.isTransactionActive) await q.rollbackTransaction();
          this.logger.warn(
            'Campaign details deferred until next permitted request',
          );
        }
      } else {
        statsLock = (
          await q.query('SELECT pg_try_advisory_lock(749211) AS ok')
        )[0].ok;
        if (!statsLock)
          throw new ConflictException('Сбор статистики A/B уже выполняется');
        if (!this.promotion.mock) {
          const [latest] = await q.query(
            "SELECT max(at) AS at FROM (SELECT (meta->>'last_attempt')::timestamptz AS at FROM ab_tests UNION ALL SELECT started_at FROM sync_runs WHERE entity='fullstats' AND id<>$1 AND meta->>'requested'='true') s",
            [run.id],
          );
          if (
            latest?.at &&
            Date.now() - new Date(latest.at).getTime() <
              env.WB_FULLSTATS_COOLDOWN_SECONDS * 1000
          )
            throw new ConflictException('Выдерживается лимит fullstats WB');
        }
        const campaigns = await q.query(
          `SELECT c.* FROM campaigns c WHERE c.status='9'
          ORDER BY EXISTS(SELECT 1 FROM ab_tests t JOIN ab_plans p ON p.test_id=t.id WHERE t.campaign_id=c.id AND p.status IN ('scheduled','running')) DESC,
          (SELECT max(s.synced_at) FROM campaign_stats s WHERE s.campaign_id=c.id) ASC NULLS FIRST,c.wb_campaign_id LIMIT 50`,
        );
        const to = moscowDate(new Date()),
          from = moscowDate(new Date(Date.now() - 86400000));
        const all = new Map<string, unknown>();
        for (let offset = 0; offset < campaigns.length; offset += 50) {
          await q.query(
            'UPDATE sync_runs SET meta=meta || \'{"requested":true}\'::jsonb WHERE id=$1',
            [run.id],
          );
          const rows = await this.promotion.getFullstats(
            campaigns
              .slice(offset, offset + 50)
              .map((c: any) => Number(c.wb_campaign_id)),
            from,
            to,
          );
          fetched += rows.length;
          for (const row of rows) all.set(String(row.advertId), row);
        }
        await q.startTransaction();
        for (const c of campaigns) {
          await q.query(
            'INSERT INTO campaign_stats(campaign_id,date_from,date_to,raw) VALUES($1,$2,$3,$4) ON CONFLICT(campaign_id,date_from,date_to) DO UPDATE SET raw=excluded.raw,synced_at=now()',
            [
              c.id,
              from,
              to,
              JSON.stringify(
                all.get(c.wb_campaign_id) || {
                  advertId: Number(c.wb_campaign_id),
                  days: [],
                },
              ),
            ],
          );
          upserted++;
        }
        await q.commitTransaction();
      }
      const [[done]] = await q.query(
        "UPDATE sync_runs SET status='success',finished_at=now(),fetched=$1,upserted=$2 WHERE id=$3 RETURNING *",
        [fetched, upserted, run.id],
      );
      return done;
    } catch (e) {
      if (q.isTransactionActive) await q.rollbackTransaction();
      if (!run) throw e;
      this.logger.error(`Sync ${entity} failed (${run.id})`);
      const message =
        e instanceof ConflictException
          ? e.message
          : 'Источник WB недоступен или вернул некорректные данные. Проверьте токены и лимиты.';
      const [[failed]] = await q.query(
        "UPDATE sync_runs SET status='failed',finished_at=now(),fetched=$1,upserted=0,error=$2 WHERE id=$3 RETURNING *",
        [fetched, message, run.id],
      );
      if (e instanceof ConflictException) throw e;
      return failed;
    } finally {
      if (statsLock) await q.query('SELECT pg_advisory_unlock(749211)');
      if (locked) await q.query('SELECT pg_advisory_unlock($1)', [key]);
      await q.release();
    }
  }
  private async linkKnown(q: any) {
    const campaigns = await q.query(
      'SELECT id,raw FROM campaigns WHERE raw IS NOT NULL',
    );
    for (const c of campaigns) {
      if (!Array.isArray(c.raw.nm_ids)) continue;
      await q.query('DELETE FROM campaign_products WHERE campaign_id=$1', [
        c.id,
      ]);
      await q.query(
        'INSERT INTO campaign_products(campaign_id,product_id) SELECT $1,id FROM products WHERE nm_id=ANY($2::text[]) ON CONFLICT DO NOTHING',
        [c.id, c.raw.nm_ids.map(String)],
      );
    }
  }
  @Cron('0 * * * *') async productsCron() {
    if (env.CRON_ENABLED === 'true') await this.safeRun('products');
  }
  @Cron('*/30 * * * *') async campaignsCron() {
    if (env.CRON_ENABLED === 'true') await this.safeRun('campaigns');
  }
  @Cron('*/30 * * * *') async statsCron() {
    if (env.CRON_ENABLED === 'true') await this.safeRun('fullstats');
  }
  private async safeRun(entity: Entity) {
    try {
      await this.run(entity);
    } catch {
      this.logger.warn(`Skipped ${entity}: another run or cooldown`);
    }
  }
}
