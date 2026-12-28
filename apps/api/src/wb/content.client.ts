import { reserveWbRequest, deferWbRequest } from './gate';
import { z } from 'zod';
import cardsFixture from './fixtures/cards.json';
import cardFixture from './fixtures/card.json';
import { env } from '../env';
import { TransportOptions, WbError, WbTransport } from './transport';

export const nmIdSchema = z
  .string()
  .regex(
    /^[1-9]\d{0,31}$/,
    'nm_id должен содержать от 1 до 32 цифр без ведущих нулей',
  );
const cardSchema = z
  .object({
    nmID: z.union([z.number().int().positive().safe(), nmIdSchema]),
    vendorCode: z.string().max(255).nullish(),
    title: z.string().max(500).nullish(),
    brand: z.string().max(255).nullish(),
    photos: z
      .array(
        z
          .object({
            big: z.string().optional(),
            c516x688: z.string().optional(),
            c246x328: z.string().optional(),
            square: z.string().optional(),
          })
          .passthrough(),
      )
      .default([]),
  })
  .passthrough();
const listSchema = z.object({
  cards: z.array(cardSchema),
  cursor: z
    .object({
      updatedAt: z.string().optional(),
      nmID: z.number().optional(),
      total: z.number().int().nonnegative(),
    })
    .optional(),
});
export type WbCard = z.infer<typeof cardSchema>;
export interface CardsFilter {
  textSearch?: string;
  limit?: number;
  cursor?: { updatedAt?: string; nmID?: number };
}
export interface SaveMediaInput {
  nmId: string;
  urls: string[];
  file?: Buffer;
}
export interface SaveMediaResult {
  nmId: string;
  updated: boolean;
  media_id?: string;
}
export type ClientOptions = Partial<Omit<TransportOptions, 'baseUrl'>> & {
  mock?: boolean;
};
export class WbContentClient {
  readonly mock: boolean;
  private readonly transport: WbTransport;
  constructor(options: ClientOptions = {}) {
    const token = options.token ?? env.WB_CONTENT_TOKEN ?? '';
    this.mock = (options.mock ?? env.MOCK_WB === 'true') || !token.trim();
    this.transport = new WbTransport({
      baseUrl: 'https://content-api.wildberries.ru',
      token,
      intervalMs: env.WB_RATE_LIMIT_MS,
      fullstatsCooldownMs: env.WB_FULLSTATS_COOLDOWN_SECONDS * 1000,
      mediaCooldownMs: env.WB_MEDIA_COOLDOWN_SECONDS * 1000,
      timeoutMs: env.WB_REQUEST_TIMEOUT_MS,
      beforeRequest: this.mock
        ? undefined
        : async (_path, group) => {
            if (group === 'media')
              await reserveWbRequest('media', env.WB_MEDIA_COOLDOWN_SECONDS);
          },
      onRateLimit: this.mock
        ? undefined
        : async (_path, group, until) => {
            if (group === 'media') await deferWbRequest('media', until);
          },
      ...options,
    });
  }
  async getCardsList(filter: CardsFilter = {}) {
    const parsed = z
      .object({
        textSearch: z.string().max(255).optional(),
        limit: z.number().int().min(1).max(100).default(100),
        cursor: z
          .object({
            updatedAt: z.string().optional(),
            nmID: z.number().int().optional(),
          })
          .optional(),
      })
      .safeParse(filter);
    if (!parsed.success)
      throw new WbError('WB_REQUEST', 'Некорректный фильтр карточек');
    const f = parsed.data;
    let data: unknown;
    if (this.mock) {
      const all = [...cardsFixture.cards, cardFixture].filter(
        (c) =>
          !f.textSearch ||
          String(c.nmID) === f.textSearch ||
          c.vendorCode.toLowerCase().includes(f.textSearch.toLowerCase()),
      );
      const cards = all
        .filter((c) => !f.cursor?.nmID || c.nmID > f.cursor.nmID)
        .slice(0, f.limit);
      data = {
        cards,
        cursor: { total: cards.length, nmID: cards.at(-1)?.nmID },
      };
    } else
      data = await this.transport.request(
        'POST',
        '/content/v2/get/cards/list',
        {
          settings: {
            sort: { ascending: true },
            cursor: { limit: f.limit, ...f.cursor },
            filter: {
              withPhoto: -1,
              ...(f.textSearch ? { textSearch: f.textSearch } : {}),
            },
          },
        },
      );
    const result = listSchema.safeParse(data);
    if (!result.success)
      throw new WbError(
        'WB_INVALID_RESPONSE',
        'WB вернул некорректный список карточек',
      );
    return result.data;
  }
  async getCardByNmId(nmId: string): Promise<WbCard> {
    if (!nmIdSchema.safeParse(nmId).success)
      throw new WbError('WB_REQUEST', 'Некорректный nm_id');
    let cursor: CardsFilter['cursor'];
    const visited = new Set<string>();
    for (let page = 0; page < 100; page++) {
      const result = await this.getCardsList({
        textSearch: nmId,
        limit: 100,
        cursor,
      });
      const card = result.cards.find((c) => String(c.nmID) === nmId);
      if (card) return card;
      if (result.cards.length < 100 || (result.cursor?.total ?? 0) < 100) break;
      const next = result.cursor;
      if (
        !next?.updatedAt ||
        next.nmID === undefined ||
        visited.has(JSON.stringify(next))
      )
        throw new WbError(
          'WB_INVALID_RESPONSE',
          'WB вернул некорректный курсор карточек',
        );
      visited.add(JSON.stringify(next));
      cursor = { updatedAt: next.updatedAt, nmID: next.nmID };
      if (page === 99)
        throw new WbError(
          'WB_INVALID_RESPONSE',
          'Превышено число страниц ответа WB',
        );
    }
    throw new WbError(
      'WB_NOT_FOUND',
      `Товар ${nmId} не найден среди карточек вашего кабинета WB`,
      404,
    );
  }
  async mediaStatus(taskId: string): Promise<boolean> {
    if (this.mock) return true;
    if (!z.uuid().safeParse(taskId).success) return false;
    const result = await this.transport.request<{ data?: { status?: string } }>(
      'GET',
      `/api/content/v3/media/${taskId}/status`,
    );
    return result.data?.status === 'success';
  }
  async saveMedia(input: SaveMediaInput): Promise<SaveMediaResult> {
    if (this.mock)
      return {
        nmId: input.nmId,
        updated: true,
        media_id: `mock-${input.nmId}`,
      };
    if (
      !nmIdSchema.safeParse(input.nmId).success ||
      (!input.file &&
        (!input.urls.length ||
          input.urls.some((url) => !url.startsWith('https://'))))
    )
      throw new WbError('WB_REQUEST', 'Для WB нужны публичные HTTPS URL');
    const form = new FormData();
    if (input.file)
      form.set(
        'uploadfile',
        new Blob([new Uint8Array(input.file)], { type: 'image/webp' }),
        'cover.webp',
      );
    const result = await this.transport.request<{
      error?: boolean;
      data?: { taskId?: string };
    }>(
      'POST',
      input.file ? '/content/v3/media/file' : '/content/v3/media/save',
      input.file ? form : { nmId: Number(input.nmId), data: input.urls },
      'media',
      input.file ? { 'X-Nm-Id': input.nmId, 'X-Photo-Number': '1' } : {},
    );
    if (result.error)
      throw new WbError('WB_REQUEST', 'WB отклонил загрузку медиа');
    // Asynchronous acceptance is not proof that WB changed the cover.
    const taskId = result.data?.taskId;
    if (!taskId)
      throw new WbError(
        'WB_INVALID_RESPONSE',
        'WB не вернул идентификатор загрузки',
      );
    let updated = false;
    try {
      updated = await this.mediaStatus(taskId);
    } catch {
      /* Accepted; poll on the next tick. */
    }
    return { nmId: input.nmId, updated, media_id: taskId };
  }
}
