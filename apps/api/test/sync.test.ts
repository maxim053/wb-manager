import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { db } = require('../dist/data-source.js');
const { seed } = require('../dist/seed.js');
const { AppModule } = require('../dist/app.js');
const { SyncService } = require('../dist/sync/service.js');
const { AbService } = require('../dist/ab-tests/service.js');
const { WbContentClient } = require('../dist/wb/content.client.js');
const { NestFactory } = require('@nestjs/core');
let app: any,
  service: any,
  base: string,
  admin: string,
  original: string[],
  testId: string,
  uid: string,
  token: string;
async function req(path: string, t = admin, method = 'GET', body?: unknown) {
  const r = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${t}`,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}
beforeAll(async () => {
  await db.initialize();
  await db.runMigrations();
  await seed();
  original = (await db.query('SELECT id FROM products')).map((p: any) => p.id);
  app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  await app.listen(0, '0.0.0.0');
  base = (await app.getUrl()) + '/api';
  service = app.get(SyncService);
  admin = (
    await req('/auth/login', '', 'POST', {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    })
  ).body.accessToken;
  const u = await req('/users', admin, 'POST', {
    email: 'sync@example.test',
    password: 'Sync-Tests-Only-2026!',
    name: 'Sync',
    role: 'user',
  });
  uid = u.body.id;
  token = (
    await req('/auth/login', '', 'POST', {
      email: 'sync@example.test',
      password: 'Sync-Tests-Only-2026!',
    })
  ).body.accessToken;
}, 30000);
afterAll(async () => {
  vi.restoreAllMocks();
  if (testId) await db.query('DELETE FROM ab_tests WHERE id=$1', [testId]);
  if (uid) await db.query('DELETE FROM users WHERE id=$1', [uid]);
  await db.query('DELETE FROM products WHERE NOT(id=ANY($1::uuid[]))', [
    original,
  ]);
  await app?.close();
  await db.destroy();
});
it('products sync is idempotent and exposes source/freshness', async () => {
  const r = await req('/sync/products', admin, 'POST');
  expect(r.status).toBe(200);
  expect(r.body.status).toBe('success');
  expect(r.body.upserted).toBe(3);
  const before = await db.query('SELECT id,nm_id FROM products ORDER BY nm_id');
  expect((await service.runProducts()).status).toBe('success');
  expect(
    await db.query('SELECT id,nm_id FROM products ORDER BY nm_id'),
  ).toEqual(before);
  const p = await req('/products?source=wb');
  expect(
    p.body.items.every((p: any) => p.source === 'wb' && p.fetched_at),
  ).toBe(true);
  expect(
    (await req('/sync/runs?entity=products')).body.length,
  ).toBeGreaterThanOrEqual(2);
});
it('campaign sync links known products and keeps identifiers', async () => {
  expect((await service.runCampaigns()).status).toBe('success');
  const a = await req('/campaigns?search=900001');
  expect(a.body.total).toBe(1);
  const c = a.body.items[0];
  expect((await req(`/campaigns/${c.id}`)).body.products.length).toBe(2);
  await service.runCampaigns();
  expect((await req('/campaigns?search=900001')).body.items[0].id).toBe(c.id);
});
it('UUID AB creation and migration rollback preserve tests', async () => {
  const [c] = await db.query(
    "SELECT * FROM campaigns WHERE wb_campaign_id='900001'",
  );
  const [p] = await db.query("SELECT * FROM products WHERE nm_id='100000002'");
  const [u] = await db.query("SELECT id FROM users WHERE role='admin'");
  const t = await app.get(AbService).create(
    {
      product_id: p.id,
      campaign_id: c.id,
      name: 'Sync compatibility',
      strategy: 'daily',
      control_hours: 1,
      min_impressions: 1000,
      wilson_z: 1.96,
      winner_threshold_pp: 0.5,
      variants: [
        { label: 'A', image_url: 'https://example.com/a.jpg' },
        { label: 'B', image_url: 'https://example.com/b.jpg' },
      ],
    },
    u.id,
  );
  testId = t.id;
  await db.query(
    'INSERT INTO ab_observations(test_id,variant_id,observed_at,impressions,clicks) SELECT test_id,id,now(),100,5 FROM ab_variants WHERE test_id=$1 LIMIT 1',
    [testId],
  );
  await revertSync();
  expect(
    (
      await db.query('SELECT campaign_id FROM ab_tests WHERE id=$1', [testId])
    )[0].campaign_id,
  ).toBe('900001');
  await db.runMigrations();
  const [restored] = await db.query('SELECT * FROM ab_tests WHERE id=$1', [
    testId,
  ]);
  expect(restored.wb_campaign_id).toBe('900001');
  expect(restored.campaign_id).toMatch(/^[a-f0-9-]{36}$/);
  expect(
    (await db.query('SELECT * FROM ab_variants WHERE test_id=$1', [testId]))
      .length,
  ).toBe(2);
  await service.runProducts();
  await service.runCampaigns();
});
it('fullstats stores aggregates without changing observations', async () => {
  const before = await db.query('SELECT * FROM ab_observations ORDER BY id');
  expect((await service.runFullstats()).status).toBe('success');
  expect(
    (await db.query('SELECT * FROM campaign_stats')).length,
  ).toBeGreaterThan(0);
  expect(await db.query('SELECT * FROM ab_observations ORDER BY id')).toEqual(
    before,
  );
});
it('parallel sync receives 409 and failures are recorded safely', async () => {
  const client = app.get(WbContentClient);
  const originalGet = client.getCardsList.bind(client);
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    ready = new Promise<void>((r) => (entered = r));
  const spy = vi
    .spyOn(client, 'getCardsList')
    .mockImplementationOnce(async (...args: any[]) => {
      entered();
      await gate;
      return originalGet(...args);
    });
  const first = service.runProducts();
  await ready;
  try {
    expect((await req('/sync/products', admin, 'POST')).status).toBe(409);
  } finally {
    release();
  }
  expect((await first).status).toBe('success');
  spy.mockRejectedValueOnce(new Error('secret-token'));
  const failed = await service.runProducts();
  expect(failed.status).toBe('failed');
  expect(failed.error).not.toContain('secret-token');
  spy.mockRestore();
});
it('products view permits campaign reads; only settings edit permits sync', async () => {
  expect((await req('/campaigns', token)).status).toBe(403);
  expect((await req('/sync/products', token, 'POST')).status).toBe(403);
  await db.query(
    "INSERT INTO user_module_access(user_id,module_code,level) VALUES($1,'products','view')",
    [uid],
  );
  expect((await req('/campaigns', token)).status).toBe(200);
  expect((await req('/sync/products', token, 'POST')).status).toBe(403);
  await db.query(
    "INSERT INTO user_module_access(user_id,module_code,level) VALUES($1,'settings','edit')",
    [uid],
  );
  expect((await req('/sync/products', token, 'POST')).status).toBe(200);
});

it('revert/run ignores unknown and preserves the actual campaign relation', async () => {
  const [real] = await db.query('SELECT * FROM ab_tests WHERE id=$1', [testId]);
  const before = await db.query(
    'SELECT * FROM ab_observations WHERE test_id=$1 ORDER BY id',
    [testId],
  );
  const ids: string[] = [];
  try {
    for (const wbId of [null, 'unknown']) {
      const [row] = await db.query(
        "INSERT INTO ab_tests(product_id,name,strategy,wb_campaign_id) VALUES($1,'No campaign','daily',$2) RETURNING id",
        [real.product_id, wbId],
      );
      ids.push(row.id);
    }
    // The FK is authoritative even when the legacy column is stale.
    await db.query("UPDATE ab_tests SET wb_campaign_id='unknown' WHERE id=$1", [
      testId,
    ]);
    await revertSync();
    expect(
      (
        await db.query('SELECT campaign_id FROM ab_tests WHERE id=$1', [testId])
      )[0].campaign_id,
    ).toBe(real.wb_campaign_id);
    expect(
      (
        await db.query(
          'SELECT campaign_id FROM ab_tests WHERE id=ANY($1::uuid[])',
          [ids],
        )
      ).every((t: any) => t.campaign_id === 'unknown'),
    ).toBe(true);
    await db.runMigrations();
    expect(
      await db.query("SELECT id FROM campaigns WHERE wb_campaign_id='unknown'"),
    ).toEqual([]);
    expect(
      (
        await db.query(
          'SELECT campaign_id FROM ab_tests WHERE id=ANY($1::uuid[])',
          [ids],
        )
      ).every((t: any) => t.campaign_id === null),
    ).toBe(true);
    const [linked] = await db.query(
      'SELECT c.wb_campaign_id FROM ab_tests t JOIN campaigns c ON c.id=t.campaign_id WHERE t.id=$1',
      [testId],
    );
    expect(linked.wb_campaign_id).toBe(real.wb_campaign_id);
    expect(
      await db.query(
        'SELECT * FROM ab_observations WHERE test_id=$1 ORDER BY id',
        [testId],
      ),
    ).toEqual(before);
    expect(
      (await db.query('SELECT * FROM ab_variants WHERE test_id=$1', [testId]))
        .length,
    ).toBe(2);
  } finally {
    await db.runMigrations();
    await db.query('DELETE FROM ab_tests WHERE id=ANY($1::uuid[])', [ids]);
  }
});

async function revertSync() {
  while (
    Number(
      (
        await db.query(
          'SELECT timestamp FROM migrations ORDER BY id DESC LIMIT 1',
        )
      )[0].timestamp,
    ) > 1730000003000
  )
    await db.undoLastMigration();
  await db.undoLastMigration();
}

it('fullstats cooldown uses success: 12:00 success, 12:30 deferred, 13:05 attempts again', async () => {
  await service.runCampaigns();
  const { WbPromotionClient } = require('../dist/wb/promotion.client.js');
  const { env } = require('../dist/env.js');
  const previous = env.WB_FULLSTATS_COOLDOWN_MINUTES;
  env.WB_FULLSTATS_COOLDOWN_MINUTES = 60;
  await db.query(
    'UPDATE wb_fullstats_state SET last_success_at=NULL,retry_after_at=NULL',
  );
  let now = Date.parse('2031-01-01T12:00:00Z');
  const fetcher = vi.fn(async () =>
    Response.json({
      rows: [
        {
          advertId: 900001,
          nmId: 100000003,
          date: '2031-01-01',
          conversionType: 'direct',
          views: 100,
          clicks: 5,
        },
      ],
    }),
  );
  const client = () =>
    new WbPromotionClient({
      mock: false,
      token: 'test-only',
      fetch: fetcher,
      now: () => now,
      intervalMs: 0,
      sleep: async () => {},
      logger: { log: () => {}, error: () => {} },
    });
  const first = new SyncService(app.get(WbContentClient), client());
  try {
    const success = await first.run('fullstats', new Date(now));
    expect(success.status).toBe('success');
    expect(fetcher).toHaveBeenCalledTimes(1);
    now = Date.parse('2031-01-01T12:30:00Z');
    const skipped = await new SyncService(
      app.get(WbContentClient),
      client(),
    ).run('fullstats', new Date(now));
    expect(skipped).toMatchObject({
      status: 'deferred',
      reason: 'rate_limit',
      error: null,
    });
    expect(new Date(skipped.next_allowed_at).toISOString()).toBe(
      '2031-01-01T13:00:00.000Z',
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    const history = await req('/sync/runs?entity=fullstats&limit=1');
    expect(history.body[0].last_success.id).toBe(success.id);
    expect(history.body[0].last_success.fetched).toBe(success.fetched);
    now = Date.parse('2031-01-01T13:05:00Z');
    expect((await first.run('fullstats', new Date(now))).status).toBe(
      'success',
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
    // A real error after the window must not move the success clock.
    now = Date.parse('2031-01-01T14:06:00Z');
    fetcher.mockImplementation(async () => new Response('', { status: 503 }));
    const failed = await first.run('fullstats', new Date(now));
    expect(failed.status).toBe('failed');
    expect(failed.meta.source_unavailable).toBe(true);
    expect(
      new Date(
        (await db.query('SELECT last_success_at FROM wb_fullstats_state'))[0]
          .last_success_at,
      ).toISOString(),
    ).toBe('2031-01-01T13:05:00.000Z');
    const attempts = fetcher.mock.calls.length;
    now += 60000;
    fetcher.mockImplementation(async () => Response.json({ rows: [] }));
    expect((await first.run('fullstats', new Date(now))).status).toBe(
      'success',
    );
    expect(fetcher).toHaveBeenCalledTimes(attempts + 1);
  } finally {
    env.WB_FULLSTATS_COOLDOWN_MINUTES = previous;
    await db.query(
      'UPDATE wb_fullstats_state SET last_success_at=NULL,retry_after_at=NULL',
    );
  }
});
it('429 honors Retry-After across clients without pretending it was a successful request', async () => {
  await service.runCampaigns();
  const { WbPromotionClient } = require('../dist/wb/promotion.client.js');
  await db.query(
    'UPDATE wb_fullstats_state SET last_success_at=NULL,retry_after_at=NULL',
  );
  let now = Date.parse('2031-02-01T12:00:00Z');
  const fetcher = vi.fn(
    async () =>
      new Response('', { status: 429, headers: { 'Retry-After': '7200' } }),
  );
  const options = {
    mock: false,
    token: 'test-only',
    fetch: fetcher,
    now: () => now,
    intervalMs: 0,
    logger: { log: () => {}, error: () => {} },
  };
  try {
    const deferred = await new SyncService(
      app.get(WbContentClient),
      new WbPromotionClient(options),
    ).run('fullstats', new Date(now));
    expect(deferred.status).toBe('deferred');
    expect(new Date(deferred.next_allowed_at).toISOString()).toBe(
      '2031-02-01T14:00:00.000Z',
    );
    expect(
      (await db.query('SELECT last_success_at FROM wb_fullstats_state'))[0]
        .last_success_at,
    ).toBeNull();
    now += 3600000;
    await expect(
      new WbPromotionClient(options).getFullstats(
        [900001],
        '2031-02-01',
        '2031-02-01',
      ),
    ).rejects.toMatchObject({ code: 'WB_RATE_LIMIT' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    await db.query(
      'UPDATE wb_fullstats_state SET last_success_at=NULL,retry_after_at=NULL',
    );
  }
});
it('abandoned run becomes interrupted, while the next run can succeed', async () => {
  const [old] = await db.query(
    "INSERT INTO sync_runs(entity,status) VALUES('products','running') RETURNING id",
  );
  await service.runProducts();
  expect(
    (
      await db.query('SELECT status,reason,error FROM sync_runs WHERE id=$1', [
        old.id,
      ])
    )[0],
  ).toEqual({ status: 'interrupted', reason: 'process_restart', error: null });
});
it('migration reclassifies historical limit/restart failures and preserves successful counters', async () => {
  const ids: string[] = [];
  try {
    await db.undoLastMigration();
    const [success] = await db.query(
      "INSERT INTO sync_runs(entity,status,started_at,finished_at,fetched,upserted,meta) VALUES('fullstats','success','2032-01-01T12:00:00Z','2032-01-01T12:00:00Z',17,21,'{\"requested\":true,\"mock\":false}') RETURNING id",
    );
    ids.push(success.id);
    const [limit] = await db.query(
      "INSERT INTO sync_runs(entity,status,started_at,error) VALUES('fullstats','failed','2032-01-01T12:30:00Z','Выдерживается лимит fullstats WB') RETURNING id",
    );
    ids.push(limit.id);
    const [crash] = await db.query(
      "INSERT INTO sync_runs(entity,status,error) VALUES('products','failed','Процесс завершился до окончания синхронизации') RETURNING id",
    );
    ids.push(crash.id);
    await db.runMigrations();
    expect(
      (
        await db.query(
          'SELECT status,reason,error FROM sync_runs WHERE id=$1',
          [limit.id],
        )
      )[0],
    ).toEqual({ status: 'deferred', reason: 'rate_limit', error: null });
    expect(
      (
        await db.query('SELECT status,reason FROM sync_runs WHERE id=$1', [
          crash.id,
        ])
      )[0],
    ).toEqual({ status: 'interrupted', reason: 'process_restart' });
    expect(
      (
        await db.query('SELECT fetched,upserted FROM sync_runs WHERE id=$1', [
          success.id,
        ])
      )[0],
    ).toEqual({ fetched: 17, upserted: 21 });
    await db.undoLastMigration();
    await db.runMigrations();
    expect(
      (
        await db.query('SELECT status FROM sync_runs WHERE id=$1', [limit.id])
      )[0].status,
    ).toBe('deferred');
  } finally {
    await db.runMigrations();
    await db.query('DELETE FROM sync_runs WHERE id=ANY($1::uuid[])', [ids]);
    await db.query(
      'UPDATE wb_fullstats_state SET last_success_at=NULL,retry_after_at=NULL',
    );
  }
});
