import { z } from 'zod';
import { env } from '../env';
import { ClientOptions } from './content.client';
import { WbError, WbTransport } from './transport';
import fullstats from './fixtures/fullstats.json';
import campaigns from './fixtures/campaigns.json';
const campaignSchema = z.object({
  all: z.number(),
  adverts: z.array(
    z.object({
      type: z.number(),
      status: z.number(),
      count: z.number(),
      advert_list: z.array(
        z.object({
          advertId: z.number(),
          changeTime: z.string(),
          name: z.string().max(500).optional(),
          payment_type: z.string().optional(),
          daily_budget: z.number().nonnegative().optional(),
          nm_ids: z.array(z.union([z.number(), z.string()])).optional(),
        }),
      ),
    }),
  ),
});
const statsSchema = z.array(
  z
    .object({
      advertId: z.number().int(),
      views: z.number().optional(),
      clicks: z.number().optional(),
      sum: z.number().optional(),
      days: z.array(z.unknown()).optional(),
    })
    .passthrough(),
);
export class WbPromotionClient {
  readonly mock: boolean;
  private readonly transport: WbTransport;
  constructor(options: ClientOptions = {}) {
    const token = options.token ?? env.WB_PROMOTION_TOKEN ?? '';
    this.mock = (options.mock ?? env.MOCK_WB === 'true') || !token.trim();
    this.transport = new WbTransport({
      baseUrl: 'https://advert-api.wildberries.ru',
      token,
      intervalMs: env.WB_RATE_LIMIT_MS,
      fullstatsCooldownMs: env.WB_FULLSTATS_COOLDOWN_SECONDS * 1000,
      mediaCooldownMs: env.WB_MEDIA_COOLDOWN_SECONDS * 1000,
      timeoutMs: env.WB_REQUEST_TIMEOUT_MS,
      ...options,
    });
  }
  async getCampaigns() {
    const data = this.mock
      ? structuredClone(campaigns)
      : await this.transport.request('GET', '/adv/v1/promotion/count');
    const result = campaignSchema.safeParse(data);
    if (!result.success)
      throw new WbError(
        'WB_INVALID_RESPONSE',
        'WB вернул некорректный список кампаний',
      );
    return result.data;
  }
  async getFullstats(campaignIds: number[], dateFrom: string, dateTo: string) {
    const result = z
      .object({
        ids: z.array(z.number().int().positive().safe()).min(1).max(50),
        from: z.iso.date(),
        to: z.iso.date(),
      })
      .safeParse({ ids: campaignIds, from: dateFrom, to: dateTo });
    if (
      !result.success ||
      dateFrom > dateTo ||
      Date.parse(dateTo) - Date.parse(dateFrom) > 30 * 86400000
    )
      throw new WbError(
        'WB_REQUEST',
        'Укажите 1–50 кампаний и период до 31 дня',
      );
    const query = new URLSearchParams({
      ids: [...new Set(campaignIds)].join(','),
      beginDate: dateFrom,
      endDate: dateTo,
    });
    const data = this.mock
      ? structuredClone(fullstats).filter((s) =>
          campaignIds.includes(s.advertId),
        )
      : await this.transport.request(
          'GET',
          `/adv/v3/fullstats?${query}`,
          undefined,
          'fullstats',
        );
    const parsed = statsSchema.safeParse(data);
    if (!parsed.success)
      throw new WbError(
        'WB_INVALID_RESPONSE',
        'WB вернул некорректную статистику',
      );
    return parsed.data;
  }
}
