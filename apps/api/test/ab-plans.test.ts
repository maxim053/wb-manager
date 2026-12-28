import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { db } = require('../dist/data-source.js');
const { seed } = require('../dist/seed.js');
const { AbService } = require('../dist/ab-tests/service.js');
const { AbEngine } = require('../dist/ab-tests/engine.js');
const { WbContentClient } = require('../dist/wb/content.client.js');
const {
  WbPromotionClient,
  normalizeFullstats,
} = require('../dist/wb/promotion.client.js');
const { windowAt, nextPhoto, planResult } = require('../dist/ab-tests/plan.js');
const config = {
  first_day: '2030-01-02',
  start_hour: 10,
  end_hour: 22,
  budget: 2000,
  max_days: 3,
  min_impressions: 400,
  min_lift_percent: 10,
  daily_impressions: 2000,
  equal_conditions: true,
};
it('Moscow windows exclude boundaries, finish after the final window and rotate quotas', () => {
  expect(
    windowAt(config, 'daily', 2, new Date('2030-01-02T06:59:59Z')).inside,
  ).toBe(false);
  expect(
    windowAt(config, 'daily', 2, new Date('2030-01-02T07:00:00Z')).inside,
  ).toBe(true);
  expect(
    windowAt(config, 'daily', 2, new Date('2030-01-02T19:00:00Z')).inside,
  ).toBe(false);
  expect(
    windowAt(config, 'daily', 2, new Date('2030-01-03T19:00:00Z')).ended,
  ).toBe(true);
  expect(
    nextPhoto(config, 'daily', ['a', 'b'], new Date('2030-01-03T10:00:00Z')),
  ).toBe('b');
  expect(
    nextPhoto(
      config,
      'impressions',
      ['a', 'b'],
      new Date('2030-01-03T10:00:00Z'),
      { a: 500, b: 2000 },
    ),
  ).toBe('a');
  expect(
    nextPhoto(
      config,
      'impressions',
      ['a', 'b'],
      new Date('2030-01-02T10:00:00Z'),
      { a: 1000, b: 1000 },
    ),
  ).toBeNull();
});
it('winner needs volume, non-overlap, relative lift and completion; stop never declares a winner', () => {
  const rows = [
    { id: 'a', label: 'A', impressions: 10000, clicks: 300 },
    { id: 'b', label: 'B', impressions: 10000, clicks: 800 },
  ];
  expect(
    planResult(rows, config, 'impressions', { a: 2, b: 2 }, true)
      .winner_variant_id,
  ).toBe('b');
  expect(
    planResult(rows, config, 'impressions', { a: 1, b: 2 }, true).status,
  ).toBe('insufficient');
  expect(
    planResult(rows, config, 'daily', {}, false).winner_variant_id,
  ).toBeNull();
  expect(
    planResult(rows, config, 'daily', {}, true, true).winner_variant_id,
  ).toBeNull();
  expect(
    planResult(rows, { ...config, min_lift_percent: 200 }, 'daily', {}, true)
      .status,
  ).toBe('inconclusive');
  expect(
    planResult(
      rows.map((r) => ({ ...r, clicks: 300 })),
      config,
      'daily',
      {},
      true,
    ).winner_variant_id,
  ).toBeNull();
});
it('flat WB statistics sum direct placements and exclude associated conversions', () => {
  const direct = {
    advertId: 12,
    nmId: 34,
    date: '2030-01-02',
    conversionType: 'direct',
    views: 100,
    clicks: 5,
    sum: 20,
    orders: 1,
  };
  const r = normalizeFullstats({
    rows: [
      direct,
      direct,
      { ...direct, conversionType: 'associated', views: 1000 },
    ],
  });
  expect(r[0].days[0].apps[0].nm[0].views).toBe(200);
  expect(r[0].clicks).toBe(10);
  expect(normalizeFullstats({ rows: [] })).toEqual([]);
  expect(() =>
    normalizeFullstats({ rows: [{ ...direct, clicks: 101 }] }),
  ).toThrow();
});
let service: any,
  engine: any,
  content: any,
  promotion: any,
  pid: string,
  cid: string,
  uid: string;
const ids: string[] = [];
beforeAll(async () => {
  await db.initialize();
  await db.runMigrations();
  await seed();
  [{ id: pid }] = await db.query(
    "SELECT id FROM products WHERE nm_id='100000003'",
  );
  [{ id: cid }] = await db.query(
    "SELECT id FROM campaigns WHERE wb_campaign_id='900001'",
  );
  [{ id: uid }] = await db.query(
    "SELECT id FROM users WHERE role='admin' LIMIT 1",
  );
  content = new WbContentClient({ mock: true });
  promotion = new WbPromotionClient({ mock: true });
  engine = new AbEngine(content);
  service = new AbService(content, engine, promotion);
});
afterAll(async () => {
  vi.restoreAllMocks();
  await db.query('DELETE FROM ab_tests WHERE id=ANY($1::uuid[])', [ids]);
  await db.query(
    "DELETE FROM campaign_stats WHERE campaign_id=$1 AND date_from='2030-01-02'",
    [cid],
  );
  await db.destroy();
});
async function create() {
  const t = await service.create(
    {
      product_id: pid,
      campaign_id: cid,
      name: 'Planner regression',
      strategy: 'daily',
      schedule: config,
      variants: [
        { label: 'A', image_url: 'https://example.test/a.webp' },
        { label: 'B', image_url: 'https://example.test/b.webp' },
      ],
    },
    uid,
  );
  ids.push(t.id);
  return t.id;
}
async function plan(id: string) {
  return (await db.query('SELECT * FROM ab_plans WHERE test_id=$1', [id]))[0];
}
it('requires consent, saves original, waits for schedule, measures deltas idempotently and restores on stop', async () => {
  const id = await create(),
    save = vi.spyOn(content, 'saveMedia');
  await expect(
    engine.command(id, 'start', {}, new Date('2030-01-01T10:00:00Z')),
  ).rejects.toThrow();
  await engine.command(
    id,
    'start',
    { consent: true },
    new Date('2030-01-01T10:00:00Z'),
  );
  expect((await plan(id)).state.original_path).toBeTruthy();
  await engine.tick(id, new Date('2030-01-02T06:59:00Z'));
  expect(save).not.toHaveBeenCalled();
  await engine.tick(id, new Date('2030-01-02T07:00:00Z'));
  expect(save).toHaveBeenCalledTimes(1);
  async function sample(at: string, views: number, clicks: number) {
    await db.query(
      `INSERT INTO campaign_stats(campaign_id,date_from,date_to,raw,synced_at) VALUES($1,'2030-01-02','2030-01-02',$2,$3) ON CONFLICT(campaign_id,date_from,date_to) DO UPDATE SET raw=excluded.raw,synced_at=excluded.synced_at`,
      [
        cid,
        JSON.stringify({
          days: [
            {
              date: '2030-01-02',
              apps: [{ nm: [{ nmId: 100000003, views, clicks }] }],
            },
          ],
        }),
        at,
      ],
    );
    await engine.tick(id, new Date(at));
  }
  await sample('2030-01-02T07:05:00Z', 100, 5);
  expect(
    (await db.query('SELECT * FROM ab_observations WHERE test_id=$1', [id]))
      .length,
  ).toBe(0);
  await sample('2030-01-02T08:05:00Z', 1100, 55);
  await engine.tick(id, new Date('2030-01-02T08:05:00Z'));
  const rows = await db.query(
    'SELECT * FROM ab_observations WHERE test_id=$1',
    [id],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].impressions).toBe(1000);
  await sample('2030-01-02T09:05:00Z', 1000, 50); // counter correction must not create negative or inflated observations
  expect(
    (await db.query('SELECT * FROM ab_observations WHERE test_id=$1', [id]))
      .length,
  ).toBe(1);
  await engine.command(
    id,
    'complete',
    { conclusion: 'Stopped' },
    new Date('2030-01-02T09:10:00Z'),
  );
  expect((await plan(id)).status).toBe('restoring');
  await engine.tick(id, new Date('2030-01-02T09:11:00Z'));
  await engine.tick(id, new Date('2030-01-02T09:12:00Z'));
  expect((await plan(id)).status).toBe('stopped');
  expect((await service.detail(id)).calculation.winner_variant_id).toBeNull();
  expect(save.mock.calls.at(-1)[0].file).toBeInstanceOf(Buffer);
  save.mockRestore();
});
it('pending upload is polled without duplicate writes; pause holds the product until confirmed restoration', async () => {
  const id = await create();
  await engine.command(
    id,
    'start',
    { consent: true },
    new Date('2030-01-01T10:00:00Z'),
  );
  const save = vi
    .spyOn(content, 'saveMedia')
    .mockResolvedValueOnce({ updated: false, media_id: 'task' });
  const status = vi.spyOn(content, 'mediaStatus').mockResolvedValue(false);
  await engine.tick(id, new Date('2030-01-02T07:00:00Z'));
  await engine.tick(id, new Date('2030-01-02T07:01:00Z'));
  expect(save).toHaveBeenCalledTimes(1);
  await engine.command(id, 'pause', {}, new Date('2030-01-02T07:02:00Z'));
  await engine.tick(id, new Date('2030-01-02T07:03:00Z'));
  expect((await plan(id)).status).toBe('restoring');
  status.mockResolvedValue(true);
  await engine.tick(id, new Date('2030-01-02T07:04:00Z'));
  await engine.tick(id, new Date('2030-01-02T07:05:00Z'));
  expect((await plan(id)).status).toBe('paused');
  const second = await create();
  await expect(
    engine.command(
      second,
      'start',
      { consent: true },
      new Date('2030-01-01T10:00:00Z'),
    ),
  ).rejects.toThrow();
  await engine.command(id, 'complete', {}, new Date('2030-01-02T07:06:00Z'));
  await engine.tick(id, new Date('2030-01-02T07:07:00Z'));
  save.mockRestore();
  status.mockRestore();
});
it('restores at window close and automatically finishes only after restoration', async () => {
  const id = await create();
  await engine.command(
    id,
    'start',
    { consent: true },
    new Date('2030-01-01T10:00:00Z'),
  );
  await engine.tick(id, new Date('2030-01-02T07:00:00Z'));
  await engine.tick(id, new Date('2030-01-02T19:00:00Z'));
  await engine.tick(id, new Date('2030-01-02T19:01:00Z'));
  expect((await plan(id)).status).toBe('scheduled');
  expect((await plan(id)).state.original_current).toBe(true);
  await engine.tick(id, new Date('2030-01-03T07:00:00Z'));
  await engine.tick(id, new Date('2030-01-03T19:00:00Z'));
  await engine.tick(id, new Date('2030-01-03T19:01:00Z'));
  expect((await plan(id)).status).toBe('insufficient');
});
it('ambiguous interrupted writes require review instead of replaying the upload', async () => {
  const id = await create();
  await engine.command(
    id,
    'start',
    { consent: true },
    new Date('2030-01-01T10:00:00Z'),
  );
  await db.query(
    `UPDATE ab_plans SET state=state||'{"pending":{"phase":"sending"}}'::jsonb WHERE test_id=$1`,
    [id],
  );
  const save = vi.spyOn(content, 'saveMedia');
  await engine.tick(id, new Date('2030-01-02T07:00:00Z'));
  expect((await plan(id)).status).toBe('needs_review');
  expect(save).not.toHaveBeenCalled();
  save.mockRestore();
});
it('overshooting a quota still permits a second measured day', () => {
  expect(
    nextPhoto(
      config,
      'impressions',
      ['a', 'b'],
      new Date('2030-01-03T10:00:00Z'),
      { a: 5000, b: 5000 },
      { a: 1, b: 1 },
      {},
    ),
  ).toBe('b');
  expect(
    nextPhoto(
      config,
      'impressions',
      ['a', 'b'],
      new Date('2030-01-03T10:00:00Z'),
      { a: 5000, b: 5400 },
      { a: 1, b: 2 },
      { b: 400 },
    ),
  ).toBe('a');
});
it('durable rate limit survives separate reservations and retains longer Retry-After', async () => {
  const { reserveWbRequest, deferWbRequest } = require('../dist/wb/gate.js');
  const key = 'test-ab-gate';
  try {
    await reserveWbRequest(key, 60);
    await expect(reserveWbRequest(key, 60)).rejects.toMatchObject({
      code: 'WB_RATE_LIMIT',
    });
    const until = Date.now() + 7200000;
    await deferWbRequest(key, until);
    await deferWbRequest(key, Date.now() + 1000);
    await expect(reserveWbRequest(key, 60)).rejects.toMatchObject({
      retryAt: until,
    });
  } finally {
    await db.query('DELETE FROM wb_request_gates WHERE key=$1', [key]);
  }
});
it('uncertain first upload cannot falsely complete without restoring the original', async () => {
  // Clean up the earlier simulated crash, then reproduce a network ambiguity.
  for (const oldId of ids)
    await db.query(
      "UPDATE ab_plans SET status='stopped' WHERE test_id=$1 AND status='needs_review'",
      [oldId],
    );
  for (const oldId of ids)
    await db.query(
      "UPDATE ab_tests SET status='completed' WHERE id=$1 AND EXISTS(SELECT 1 FROM ab_plans WHERE test_id=$1 AND status='stopped')",
      [oldId],
    );
  const { WbError } = require('../dist/wb/transport.js');
  const id = await create();
  await engine.command(
    id,
    'start',
    { consent: true },
    new Date('2030-01-01T10:00:00Z'),
  );
  const save = vi
    .spyOn(content, 'saveMedia')
    .mockRejectedValueOnce(new WbError('WB_UNAVAILABLE', 'Unavailable'));
  await engine.tick(id, new Date('2030-01-02T07:00:00Z'));
  expect((await plan(id)).status).toBe('needs_review');
  expect((await plan(id)).state.original_current).toBe(false);
  await expect(
    engine.command(id, 'restore', {}, new Date('2030-01-02T07:01:00Z')),
  ).rejects.toThrow();
  await engine.command(
    id,
    'restore',
    { confirm_restore: true },
    new Date('2030-01-02T07:01:00Z'),
  );
  await engine.tick(id, new Date('2030-01-02T07:02:00Z'));
  expect(save).toHaveBeenCalledTimes(2);
  expect(save.mock.calls.at(-1)[0].file).toBeInstanceOf(Buffer);
  expect((await plan(id)).status).toBe('restoring');
  await engine.tick(id, new Date('2030-01-02T07:03:00Z'));
  expect((await plan(id)).status).toBe('stopped');
  save.mockRestore();
});
it('new plan HTTP workflow validates photo size, schedules with consent and pauses via restoration', async () => {
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require('../dist/app.js');
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0);
  const base = (await app.getUrl()) + '/api';
  try {
    const login = await fetch(base + '/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: process.env.ADMIN_EMAIL,
        password: process.env.ADMIN_PASSWORD,
      }),
    });
    const token = (await login.json()).accessToken;
    async function request(url: string, method = 'GET', body?: unknown) {
      const response = await fetch(base + url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body instanceof FormData
            ? {}
            : { 'Content-Type': 'application/json' }),
        },
        body:
          body === undefined
            ? undefined
            : body instanceof FormData
              ? body
              : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }
    const catalog = await request('/ab-tests/catalog?product_id=' + pid);
    expect(catalog.status).toBe(200);
    expect(catalog.body.campaigns.some((c: any) => c.id === cid)).toBe(true);
    const created = await request('/ab-tests', 'POST', {
      product_id: pid,
      campaign_id: cid,
      name: 'Planned HTTP test',
      strategy: 'daily',
      schedule: config,
      variants: [{ label: 'Фото 1' }, { label: 'Фото 2' }],
    });
    expect(created.status).toBe(201);
    const id = created.body.id;
    ids.push(id);
    const detail = await request('/ab-tests/' + id);
    const sharp = require('sharp');
    const small = await sharp({
      create: { width: 16, height: 16, channels: 3, background: '#abcdab' },
    })
      .png()
      .toBuffer();
    const invalid = new FormData();
    invalid.set('image', new Blob([small], { type: 'image/png' }), 'small.png');
    expect(
      (
        await request(
          `/ab-tests/${id}/variants/${detail.body.variants[0].id}`,
          'PATCH',
          invalid,
        )
      ).status,
    ).toBe(400);
    const bytes = await sharp({
      create: { width: 700, height: 900, channels: 3, background: '#abcdef' },
    })
      .png()
      .toBuffer();
    for (const variant of detail.body.variants) {
      const body = new FormData();
      body.set('image', new Blob([bytes], { type: 'image/png' }), 'cover.png');
      expect(
        (await request(`/ab-tests/${id}/variants/${variant.id}`, 'PATCH', body))
          .status,
      ).toBe(200);
    }
    expect((await request(`/ab-tests/${id}/start`, 'POST', {})).status).toBe(
      400,
    );
    expect(
      (await request(`/ab-tests/${id}/start`, 'POST', { consent: true })).body
        .status,
    ).toBe('scheduled');
    expect(
      (await request(`/ab-tests/${id}/pause`, 'POST', {})).body.status,
    ).toBe('restoring');
    await request(`/ab-tests/${id}/tick`, 'POST', {});
    expect((await request(`/ab-tests/${id}`)).body.execution_status).toBe(
      'paused',
    );
    await request(`/ab-tests/${id}/complete`, 'POST', {});
    await request(`/ab-tests/${id}/tick`, 'POST', {});
    expect((await request(`/ab-tests/${id}`)).body.execution_status).toBe(
      'stopped',
    );
  } finally {
    await app.close();
  }
});
it('plan migration round-trips an isolated schema and refuses rollback with a reserved product', async () => {
  const {
    AbPlans1730000005000,
  } = require('../dist/migrations/1730000005000-AbPlans.js');
  const q = db.createQueryRunner();
  await q.connect();
  await q.startTransaction();
  try {
    await q.query('CREATE SCHEMA ab_plan_migration_test');
    await q.query('SET LOCAL search_path TO ab_plan_migration_test');
    await q.query(
      'CREATE TABLE products(id uuid PRIMARY KEY); CREATE TABLE ab_tests(id uuid PRIMARY KEY)',
    );
    const migration = new AbPlans1730000005000();
    await migration.up(q);
    await q.query(
      "INSERT INTO products VALUES('00000000-0000-4000-8000-000000000001'); INSERT INTO ab_tests VALUES('00000000-0000-4000-8000-000000000002'); INSERT INTO ab_plans(test_id,product_id,status,config) VALUES('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001','paused','{}')",
    );
    await expect(migration.down(q)).rejects.toThrow('возврата');
    await q.query("UPDATE ab_plans SET status='stopped'");
    await migration.down(q);
    await migration.up(q);
    expect(
      (await q.query('SELECT count(*)::int AS n FROM ab_tests'))[0].n,
    ).toBe(1);
    expect(
      (await q.query('SELECT count(*)::int AS n FROM ab_plans'))[0].n,
    ).toBe(0);
  } finally {
    await q.rollbackTransaction();
    await q.release();
  }
});
