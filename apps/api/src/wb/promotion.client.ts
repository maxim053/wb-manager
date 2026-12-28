import { reserveWbRequest, deferWbRequest } from './gate';
import { z } from 'zod';
import { env, fullstatsCooldownMs } from '../env';
import {
  fullstatsSucceeded,
  fullstatsDeferred,
  withFullstatsRequest,
} from './fullstats-gate';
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
  private readonly clock: () => number;
  private nextFullstats = 0;
  constructor(options: ClientOptions = {}) {
    this.clock = options.now ?? Date.now;
    const token = options.token ?? env.WB_PROMOTION_TOKEN ?? '';
    this.mock = (options.mock ?? env.MOCK_WB === 'true') || !token.trim();
    this.transport = new WbTransport({
      baseUrl: 'https://advert-api.wildberries.ru',
      token,
      intervalMs: env.WB_RATE_LIMIT_MS,
      fullstatsCooldownMs: 0, // Success-based gate below owns the fullstats window.
      mediaCooldownMs: env.WB_MEDIA_COOLDOWN_SECONDS * 1000,
      timeoutMs: env.WB_REQUEST_TIMEOUT_MS,
      beforeRequest: this.mock
        ? undefined
        : async (path) => {
            if (path === '/api/advert/v3/adverts')
              await reserveWbRequest('campaign-details', 3600);
          },
      onRateLimit: this.mock
        ? undefined
        : async (path, group, until) => {
            if (group === 'fullstats') {
              this.nextFullstats = Math.max(this.nextFullstats, until);
              await fullstatsDeferred(until);
            }
            if (path === '/api/advert/v3/adverts')
              await deferWbRequest('campaign-details', until);
          },
      onSuccess: this.mock
        ? undefined
        : async (_path, group) => {
            if (group === 'fullstats') {
              const now = this.clock();
              this.nextFullstats = now + fullstatsCooldownMs();
              await fullstatsSucceeded(now);
            }
          },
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
  async getCampaignDetails(ids: number[]) {
    if (this.mock)
      return campaigns.adverts
        .flatMap((g) => g.advert_list)
        .filter((c) => ids.includes(c.advertId))
        .map((c) => ({
          advertId: c.advertId,
          status: 9,
          settings: { name: c.name, paymentType: c.payment_type },
          nms: c.nm_ids.map((nmId) => ({ nmId })),
        }));
    const result = await this.transport.request<unknown>(
      'GET',
      '/api/advert/v3/adverts?advertIds=' + ids.join(','),
    );
    const schema = z.object({
      adverts: z.array(
        z.object({
          advertId: z.number().int(),
          status: z.number().int(),
          settings: z.object({ name: z.string(), paymentType: z.string() }),
          nms: z.array(z.object({ nmId: z.number().int() })),
        }),
      ),
    });
    const parsed = schema.safeParse(result);
    if (!parsed.success)
      throw new WbError(
        'WB_INVALID_RESPONSE',
        'Некорректные сведения о кампании',
      );
    return parsed.data.adverts;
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
      advertIds: [...new Set(campaignIds)].join(','),
      beginDate: dateFrom,
      endDate: dateTo,
    });
    const data = this.mock
      ? structuredClone(fullstats).filter((s) =>
          campaignIds.includes(s.advertId),
        )
      : await withFullstatsRequest(
          this.clock,
          () => this.nextFullstats,
          () =>
            this.transport.request(
              'GET',
              `/api/advert/v4/fullstats?${query}`,
              undefined,
              'fullstats',
            ),
        );
    const parsed = statsSchema.safeParse(
      this.mock ? data : normalizeFullstats(data),
    );
    if (!parsed.success)
      throw new WbError(
        'WB_INVALID_RESPONSE',
        'WB вернул некорректную статистику',
      );
    return parsed.data;
  }
}

export function normalizeFullstats(data: unknown) {
  const parsed = z
    .object({
      rows: z.array(
        z.object({
          advertId: z.number().int(),
          nmId: z.number().int(),
          date: z.string(),
          conversionType: z.string(),
          views: z.number().nonnegative(),
          clicks: z.number().nonnegative(),
          sum: z.number().nonnegative().default(0),
          orders: z.number().nonnegative().default(0),
        }),
      ),
    })
    .safeParse(data);
  if (!parsed.success)
    throw new WbError(
      'WB_INVALID_RESPONSE',
      'Некорректный формат статистики WB',
    );
  const campaigns = new Map<number, any>();
  for (const row of parsed.data.rows) {
    if (row.conversionType !== 'direct') continue;
    if (row.clicks > row.views)
      throw new WbError('WB_INVALID_RESPONSE', 'Некорректные счётчики WB');
    let c = campaigns.get(row.advertId);
    if (!c) {
      c = {
        advertId: row.advertId,
        views: 0,
        clicks: 0,
        sum: 0,
        orders: 0,
        days: [],
      };
      campaigns.set(row.advertId, c);
    }
    let day = c.days.find((d: any) => d.date === row.date);
    if (!day) {
      day = { date: row.date, apps: [{ appType: 0, nm: [] }] };
      c.days.push(day);
    }
    let nm = day.apps[0].nm.find((n: any) => n.nmId === row.nmId);
    if (!nm) {
      nm = { nmId: row.nmId, views: 0, clicks: 0, sum: 0, orders: 0 };
      day.apps[0].nm.push(nm);
    }
    for (const key of ['views', 'clicks', 'sum', 'orders'] as const) {
      nm[key] += row[key];
      c[key] += row[key];
    }
  }
  return [...campaigns.values()];
}
