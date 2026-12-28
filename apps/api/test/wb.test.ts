import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { WbContentClient } = require('../dist/wb/content.client.js');
const { WbPromotionClient } = require('../dist/wb/promotion.client.js');
const { WbTransport } = require('../dist/wb/transport.js');
describe('WB adapters', () => {
  it('fixtures and not found', async () => {
    const c = new WbContentClient({ mock: true });
    expect((await c.getCardByNmId('100000003')).nmID).toBe(100000003);
    await expect(c.getCardByNmId('999')).rejects.toMatchObject({
      code: 'WB_NOT_FOUND',
    });
    expect(
      (
        await new WbPromotionClient({ mock: true }).getFullstats(
          [900001],
          '2026-01-01',
          '2026-01-02',
        )
      )[0].advertId,
    ).toBe(900001);
  });
  it('retries 429 with Retry-After and redacts logs', async () => {
    let now = 0;
    const logs: string[] = [];
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('secret', {
          status: 429,
          headers: { 'Retry-After': '3' },
        }),
      )
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const sleep = vi.fn(async (ms: number) => {
      now += ms;
    });
    const t = new WbTransport({
      baseUrl: 'https://content-api.wildberries.ru',
      token: 'secret-token',
      intervalMs: 200,
      fullstatsCooldownMs: 3600000,
      mediaCooldownMs: 1800000,
      timeoutMs: 1000,
      fetch: fetcher,
      now: () => now,
      sleep,
      logger: {
        log: (m: string) => logs.push(m),
        error: (m: string) => logs.push(m),
      },
    });
    expect(
      await t.request('POST', '/test?secret=value', { password: 'hidden' }),
    ).toEqual({ ok: true });
    expect(sleep).toHaveBeenCalledWith(3000);
    expect(fetcher.mock.calls[0][1].headers.Authorization).toBe('secret-token');
    expect(logs.join()).not.toMatch(/secret|hidden|password/);
  });
});
it('media timeouts and 5xx are never replayed; 429 retains Retry-After', async () => {
  const options = {
    baseUrl: 'https://content-api.wildberries.ru',
    token: 'test',
    intervalMs: 0,
    fullstatsCooldownMs: 0,
    mediaCooldownMs: 0,
    timeoutMs: 1000,
    logger: { log: () => {}, error: () => {} },
    now: () => 1000,
  };
  for (const mode of ['timeout', 'server', 'limit']) {
    const fetcher = vi.fn().mockImplementation(async () => {
      if (mode === 'timeout') throw new Error('timeout');
      return new Response('', {
        status: mode === 'server' ? 503 : 429,
        headers: { 'Retry-After': '7200' },
      });
    });
    const t = new WbTransport({ ...options, fetch: fetcher });
    await expect(
      t.request('POST', '/content/v3/media/file', {}, 'media'),
    ).rejects.toMatchObject(
      mode === 'limit'
        ? { code: 'WB_RATE_LIMIT', retryAt: 7201000 }
        : { code: 'WB_UNAVAILABLE' },
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  }
});
