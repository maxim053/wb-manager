import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { calculate, wilson } = require('../dist/ab-tests/calc.js');
const { activeVariant, quotas } = require('../dist/ab-tests/rotation.js');
const { db } = require('../dist/data-source.js');
const { seed } = require('../dist/seed.js');
const { AbService } = require('../dist/ab-tests/service.js');
const { WbPromotionClient } = require('../dist/wb/promotion.client.js');
const { AppModule } = require('../dist/app.js');
const { NestFactory } = require('@nestjs/core');
const sharp = require('sharp');
describe('AB calculations', () => {
  it('Wilson, CTR and differences', () => {
    const r = calculate([
      { id: 'A', label: 'A', impressions: 1000, clicks: 50 },
      { id: 'B', label: 'B', impressions: 1000, clicks: 70 },
    ]);
    expect(r.variants[0].ctr).toBe(5);
    expect(r.variants[1].ctr).toBeCloseTo(7);
    expect(r.variants[0].ci_low).toBeCloseTo(3.81, 1);
    expect(r.variants[0].ci_high).toBeCloseTo(6.53, 1);
    expect(r.comparisons[0].difference_pp).toBeCloseTo(2);
    expect(r.status).toBe('preliminary');
    expect(wilson(0, 0).ctr).toBeNull();
  });
  it('insufficient, limited and confirmed', () => {
    const rows = [
      { id: 'A', label: 'A', impressions: 10000, clicks: 500 },
      { id: 'B', label: 'B', impressions: 10000, clicks: 1000 },
    ];
    expect(calculate(rows).status).toBe('confirmed');
    expect(calculate(rows).winner_variant_id).toBe('B');
    expect(calculate(rows, 6000).status).toBe('limited');
    expect(calculate(rows, 20000).status).toBe('insufficient');
  });
  it('daily Moscow boundary and cyclic rotation', () => {
    const t = { start_date: '2026-01-01', strategy: 'daily' };
    const vs = [
      { id: 'A', sort_order: 0 },
      { id: 'B', sort_order: 1 },
    ];
    expect(activeVariant(t, new Date('2026-01-01T20:59:59Z'), vs).id).toBe('A');
    expect(activeVariant(t, new Date('2026-01-01T21:00:00Z'), vs).id).toBe('B');
    expect(activeVariant(t, new Date('2026-01-02T21:00:00Z'), vs).id).toBe('A');
  });
  it('impressions quotas carry deficits and surplus; day shifts', () => {
    const q = quotas(
      '2026-01-01',
      new Date('2026-01-02T10:00:00Z'),
      ['A', 'B'],
      2000,
      { A: 500, B: 2500 },
    );
    expect(q[0].id).toBe('B');
    expect(q[0].remaining).toBe(-500);
    expect(q[1].remaining).toBe(1500);
    expect(
      activeVariant(
        {
          start_date: '2026-01-01',
          strategy: 'impressions',
          daily_impressions: 2000,
        },
        new Date('2026-01-02T10:00:00Z'),
        [
          { id: 'A', sort_order: 0 },
          { id: 'B', sort_order: 1 },
        ],
        { A: 500, B: 2500 },
      ).id,
    ).toBe('A');
  });
});
describe('AB HTTP and PostgreSQL', () => {
  let app: any,
    base: string,
    admin: string,
    user: string,
    uid: string,
    pid: string,
    id: string,
    second: string,
    service: any;
  async function req(
    path: string,
    token = admin,
    method = 'GET',
    body?: unknown,
  ) {
    const r = await fetch(base + path, {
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
    return { status: r.status, body: await r.json() };
  }
  beforeAll(async () => {
    await db.initialize();
    await db.runMigrations();
    await seed();
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api');
    await app.listen(0);
    base = (await app.getUrl()) + '/api';
    service = app.get(AbService);
    const login = await req('/auth/login', '', 'POST', {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    admin = login.body.accessToken;
    const created = await req('/users', admin, 'POST', {
      email: 'ab-test@example.test',
      name: 'AB tester',
      role: 'user',
      password: 'AB-Tester-Password-2026!',
    });
    uid = created.body.id;
    user = (
      await req('/auth/login', '', 'POST', {
        email: 'ab-test@example.test',
        password: 'AB-Tester-Password-2026!',
      })
    ).body.accessToken;
    [{ id: pid }] = await db.query(
      "INSERT INTO products(nm_id,name) VALUES('100000099','AB integration') RETURNING id",
    );
  }, 30000);
  afterAll(async () => {
    vi.restoreAllMocks();
    await db.query('DELETE FROM products WHERE id=$1', [pid]);
    await db.query('DELETE FROM users WHERE id=$1', [uid]);
    await app?.close();
    await db.destroy();
  });
  const payload = () => ({
    product_id: pid,
    campaign_id: '900001',
    name: 'Test covers',
    strategy: 'daily',
    variants: [
      { label: 'A', image_url: 'https://example.test/a.png' },
      { label: 'B', image_url: 'https://example.test/b.png' },
    ],
  });
  it('draft with two variants and valid multipart upload', async () => {
    const r = await req('/ab-tests', admin, 'POST', payload());
    expect(r.status).toBe(201);
    id = r.body.id;
    second = (
      await req('/ab-tests', admin, 'POST', { ...payload(), name: 'Second' })
    ).body.id;
    const d = await req(`/ab-tests/${id}`);
    expect(d.body.variants).toHaveLength(2);
    const png = await sharp({
      create: { width: 16, height: 16, channels: 3, background: '#00aaaa' },
    })
      .png()
      .toBuffer();
    const form = new FormData();
    form.set('image', new Blob([png], { type: 'image/png' }), 'cover.png');
    expect(
      (
        await req(
          `/ab-tests/${id}/variants/${d.body.variants[0].id}`,
          admin,
          'PATCH',
          form,
        )
      ).status,
    ).toBe(200);
    const bad = new FormData();
    bad.set('image', new Blob(['not a png'], { type: 'image/png' }), 'bad.png');
    expect(
      (
        await req(
          `/ab-tests/${id}/variants/${d.body.variants[0].id}`,
          admin,
          'PATCH',
          bad,
        )
      ).status,
    ).toBe(400);
  });
  it('no access and view cannot mutate; edit starts', async () => {
    expect((await req('/ab-tests', user)).status).toBe(403);
    expect((await req('/ab-tests/catalog', user)).status).toBe(403);
    await req(`/users/${uid}/access`, admin, 'PUT', {
      access: [{ module_code: 'ab_tests', level: 'view' }],
    });
    expect((await req(`/ab-tests/${id}`, user)).status).toBe(200);
    expect((await req('/ab-tests/catalog', user)).status).toBe(200);
    expect(
      (
        await req(`/ab-tests/${id}/restore`, user, 'POST', {
          confirm_restore: true,
        })
      ).status,
    ).toBe(403);
    expect((await req(`/ab-tests/${id}/start`, user, 'POST')).status).toBe(403);
    expect((await req(`/ab-tests/${id}/complete`, user, 'POST')).status).toBe(
      403,
    );
    await req(`/users/${uid}/access`, admin, 'PUT', {
      access: [{ module_code: 'ab_tests', level: 'edit' }],
    });
    const start = await req(`/ab-tests/${id}/start`, user, 'POST');
    expect(start.status).toBe(201);
    expect(start.body.status).toBe('running');
    expect(start.body.meta.observation_only).toBe(true);
    expect((await req(`/ab-tests/${second}/start`, admin, 'POST')).status).toBe(
      409,
    );
    expect((await req('/ab-tests', admin, 'POST', payload())).status).toBe(409);
  });
  it('tick idempotent and new snapshot after hour', async () => {
    const now = new Date();
    const first = await service.tick(id, now);
    expect(first.recorded).toBe(true);
    expect(first.impressions).toBe(1000);
    expect((await service.tick(id, now)).skipped).toBeTruthy();
    expect((await service.tick(id, new Date(+now + 3600000))).recorded).toBe(
      true,
    );
    const detail = await req(`/ab-tests/${id}`);
    expect(detail.body.observations).toHaveLength(2);
    expect(
      detail.body.calculation.variants.reduce(
        (n: number, v: any) => n + v.impressions,
        0,
      ),
    ).toBe(2000);
  });
  it('WB error does not create observations', async () => {
    const spy = vi
      .spyOn(app.get(WbPromotionClient), 'getFullstats')
      .mockRejectedValueOnce(new Error('secret upstream'));
    const r = await service.tick(id, new Date(Date.now() + 7200000));
    expect(r.recorded).toBe(false);
    expect((await req(`/ab-tests/${id}`)).body.observations).toHaveLength(2);
    spy.mockRestore();
  });
  it('pause/resume/complete and immutability', async () => {
    expect((await req(`/ab-tests/${id}/pause`, user, 'POST')).body.status).toBe(
      'paused',
    );
    expect(
      (await req(`/ab-tests/${id}/resume`, user, 'POST')).body.status,
    ).toBe('running');
    expect(
      (await req(`/ab-tests/${id}`, user, 'PATCH', { strategy: 'impressions' }))
        .status,
    ).toBe(409);
    expect(
      (
        await req(`/ab-tests/${id}/complete`, user, 'POST', {
          conclusion: 'Мало данных',
        })
      ).body.status,
    ).toBe('completed');
    expect((await req(`/ab-tests/${id}/start`, user, 'POST')).status).toBe(409);
  });
});
