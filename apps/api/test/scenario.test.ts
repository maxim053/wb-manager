import { beforeAll, afterAll, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { Client } = require('pg');
const name = 'wb_scenario_' + randomUUID().replaceAll('-', '');
let control: any,
  db: any,
  app: any,
  base: string,
  admin: string,
  manager: string,
  dir: string,
  seed: any,
  demoAb: string,
  demoCase: string;
const previous = {
  DATABASE_URL: process.env.DATABASE_URL,
  AB_UPLOAD_DIR: process.env.AB_UPLOAD_DIR,
  CARD_COMPARE_UPLOAD_DIR: process.env.CARD_COMPARE_UPLOAD_DIR,
};
async function req(
  route: string,
  token = admin,
  method = 'GET',
  body?: unknown,
) {
  const r = await fetch(base + route, {
    method,
    headers: {
      ...(body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });
  return { status: r.status, body: r.status === 204 ? null : await r.json() };
}
beforeAll(async () => {
  control = new Client({ connectionString: previous.DATABASE_URL });
  await control.connect();
  await control.query(`CREATE DATABASE "${name}"`);
  const url = new URL(previous.DATABASE_URL!);
  url.pathname = '/' + name;
  process.env.DATABASE_URL = url.href;
  dir = await mkdtemp(path.join(tmpdir(), 'wb-scenario-'));
  process.env.AB_UPLOAD_DIR = path.join(dir, 'ab');
  process.env.CARD_COMPARE_UPLOAD_DIR = path.join(dir, 'compare');
  ({ db } = require('../dist/data-source.js'));
  ({
    seed,
    DEMO_AB_ID: demoAb,
    DEMO_CASE_ID: demoCase,
  } = require('../dist/seed.js'));
  await db.initialize();
  await db.runMigrations();
  await seed();
  app = await require('@nestjs/core').NestFactory.create(
    require('../dist/app.js').AppModule,
    { logger: false },
  );
  app.setGlobalPrefix('api');
  await app.listen(0, '0.0.0.0');
  base = (await app.getUrl()) + '/api';
  admin = (
    await req('/auth/login', '', 'POST', {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    })
  ).body.accessToken;
  manager = (
    await req('/auth/login', '', 'POST', {
      email: 'manager@example.test',
      password: 'Manager-Dev-Only-2026!',
    })
  ).body.accessToken;
}, 30000);
afterAll(async () => {
  await app?.close();
  if (db?.isInitialized) await db.destroy();
  if (control) {
    await control.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await control.end();
  }
  if (dir) await rm(dir, { recursive: true, force: true });
  for (const [k, v] of Object.entries(previous))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
it('clean seed creates exactly the demo set and concurrent reruns preserve edits and IDs', async () => {
  const snapshot = async () => ({
    products: await db.query('SELECT id,nm_id FROM products ORDER BY nm_id'),
    campaigns: await db.query(
      'SELECT id,wb_campaign_id FROM campaigns ORDER BY id',
    ),
    tests: await db.query('SELECT id FROM ab_tests ORDER BY id'),
    cases: await db.query('SELECT id FROM card_compare_cases ORDER BY id'),
    variants: await db.query(
      'SELECT id,image_url FROM ab_variants ORDER BY id',
    ),
    links: await db.query(
      'SELECT * FROM campaign_products ORDER BY product_id',
    ),
  });
  const before = await snapshot();
  expect(before.products.map((p: any) => p.nm_id)).toEqual([
    '100000001',
    '100000003',
  ]);
  expect(before.campaigns).toHaveLength(1);
  expect(before.tests).toEqual([{ id: demoAb }]);
  expect(before.cases).toEqual([{ id: demoCase }]);
  expect(before.variants).toHaveLength(2);
  expect(before.links).toHaveLength(2);
  for (const v of before.variants)
    expect(
      (await readFile(path.resolve('apps/web/public' + v.image_url))).length,
    ).toBeGreaterThan(0);
  const [m] = await db.query(
    "SELECT id FROM users WHERE email='manager@example.test'",
  );
  await db.query(
    "UPDATE ab_tests SET name='Отредактированный демо-тест' WHERE id=$1",
    [demoAb],
  );
  await db.query(
    "UPDATE user_module_access SET level='view' WHERE user_id=$1 AND module_code='ab_tests'",
    [m.id],
  );
  await Promise.all([seed(), seed()]);
  expect(await snapshot()).toEqual(before);
  expect(
    (
      await db.query('SELECT name,status FROM ab_tests WHERE id=$1', [demoAb])
    )[0],
  ).toEqual({ name: 'Отредактированный демо-тест', status: 'draft' });
  expect(
    (
      await db.query(
        "SELECT level FROM user_module_access WHERE user_id=$1 AND module_code='ab_tests'",
        [m.id],
      )
    )[0].level,
  ).toBe('view');
  expect(
    (
      await db.query('SELECT status FROM card_compare_cases WHERE id=$1', [
        demoCase,
      ])
    )[0].status,
  ).toBe('prepare_a');
  await db.query(
    "UPDATE user_module_access SET level='edit' WHERE user_id=$1 AND module_code='ab_tests'",
    [m.id],
  );
});
it('API journey: catalog/campaign selection → two uploaded covers → start/tick → comparison imports/report → live permissions', async () => {
  const products = await req('/products');
  expect(products.status).toBe(200);
  expect(products.body.total).toBe(2);
  expect(
    products.body.items.every((p: any) => p.source === 'wb' && p.fetched_at),
  ).toBe(true);
  const product = products.body.items.find((p: any) => p.nm_id === '100000003');
  const campaigns = await req('/campaigns');
  expect(campaigns.body.total).toBe(1);
  const campaign = campaigns.body.items[0];
  expect(
    (await req(`/campaigns/${campaign.id}`)).body.products.some(
      (p: any) => p.id === product.id,
    ),
  ).toBe(true);
  expect(
    (await req('/modules', manager)).body
      .map((m: any) => [m.code, m.level])
      .sort(),
  ).toEqual([
    ['ab_tests', 'edit'],
    ['card_compare', 'edit'],
    ['products', 'view'],
  ]);
  const created = await req('/ab-tests', admin, 'POST', {
    product_id: product.id,
    campaign_id: campaign.id,
    name: 'E2E covers',
    strategy: 'daily',
    variants: [{ label: 'A' }, { label: 'B' }],
  });
  expect(created.status).toBe(201);
  const tid = created.body.id;
  const detail = (await req(`/ab-tests/${tid}`)).body;
  const sharp = require('sharp');
  for (const [i, v] of detail.variants.entries()) {
    const image = await sharp(
      await readFile(
        path.resolve(
          'apps/web/public/demo/' + (i ? 'mug-detail.svg' : 'mug.svg'),
        ),
      ),
    )
      .png()
      .toBuffer();
    const form = new FormData();
    form.append(
      'image',
      new Blob([image], { type: 'image/png' }),
      `cover-${i}.png`,
    );
    expect(
      (await req(`/ab-tests/${tid}/variants/${v.id}`, admin, 'PATCH', form))
        .status,
    ).toBe(200);
  }
  const start = await req(`/ab-tests/${tid}/start`, admin, 'POST');
  expect(start.body.status).toBe('running');
  expect(start.body.meta.observation_only).toBe(true);
  const tick = await req(`/ab-tests/${tid}/tick`, admin, 'POST');
  expect(tick.body.recorded).toBe(true);
  const report = (await req(`/ab-tests/${tid}/report`)).body;
  const active = report.variants.find((v: any) => v.impressions > 0);
  expect(active.ctr).toBe(5);
  expect(active.ci_low).toBeGreaterThan(0);
  expect(active.ci_high).toBeGreaterThan(active.ctr);
  expect(report.status).toBe('insufficient');
  expect(
    (await req(`/ab-tests/${tid}/tick`, admin, 'POST')).body.skipped,
  ).toBeTruthy();
  await req(`/ab-tests/${tid}/pause`, admin, 'POST');
  const cc = await req('/card-compare/cases', manager, 'POST', {
    name: 'E2E compare',
    product_id: product.id,
    period_a_from: '2026-12-01',
    period_a_to: '2026-12-07',
    period_b_from: '2026-12-08',
    period_b_to: '2026-12-14',
  });
  expect(cc.status).toBe(201);
  for (const [side, file] of [
    ['a', 'period-a.csv'],
    ['b', 'period-b.xlsx'],
  ]) {
    const form = new FormData();
    form.append(
      'file',
      new Blob([
        await readFile(
          new URL('./fixtures/card-compare/' + file, import.meta.url),
        ),
      ]),
      file,
    );
    const uploaded = await req(
      `/card-compare/cases/${cc.body.id}/files`,
      manager,
      'POST',
      form,
    );
    expect(uploaded.status).toBe(201);
    const m = uploaded.body.parsed_meta;
    const confirmed = await req(
      `/card-compare/cases/${cc.body.id}/files/${uploaded.body.id}/confirm`,
      manager,
      'POST',
      {
        side,
        mapping: m.proposed_mapping,
        header_row: m.header_row,
        header_depth: m.header_depth,
      },
    );
    expect(confirmed.body.parsed_status).toBe('parsed');
  }
  const c = (await req(`/card-compare/cases/${cc.body.id}`, manager)).body;
  expect(c.items).toHaveLength(4);
  const r = (await req(`/card-compare/cases/${cc.body.id}/report`, manager))
    .body;
  expect(r.status).toBe('ready');
  expect(
    r.rows.find((x: any) => x.own).metrics.find((x: any) => x.metric === 'ctr')
      .delta,
  ).toBeCloseTo(2);
  const u = await req('/users', admin, 'POST', {
    email: 'no-access@example.test',
    password: 'No-Access-Only-2026!',
    role: 'user',
    name: 'Без прав',
  });
  const jwt = (
    await req('/auth/login', '', 'POST', {
      email: 'no-access@example.test',
      password: 'No-Access-Only-2026!',
    })
  ).body.accessToken;
  expect((await req('/modules', jwt)).body).toEqual([]);
  for (const route of [
    '/products',
    '/campaigns',
    '/ab-tests',
    '/card-compare/cases',
  ])
    expect((await req(route, jwt)).status).toBe(403);
  await req(`/users/${u.body.id}/access`, admin, 'PUT', {
    access: [{ module_code: 'card_compare', level: 'view' }],
  });
  expect((await req('/card-compare/cases', jwt)).status).toBe(200);
  expect(
    (
      await req(`/card-compare/cases/${cc.body.id}`, jwt, 'PATCH', {
        goal: 'Новая цель',
      })
    ).status,
  ).toBe(403);
  await req(`/users/${u.body.id}/access`, admin, 'PUT', {
    access: [{ module_code: 'card_compare', level: 'edit' }],
  });
  expect(
    (
      await req(`/card-compare/cases/${cc.body.id}`, jwt, 'PATCH', {
        goal: 'Новая цель',
      })
    ).status,
  ).toBe(200);
  await req(`/users/${u.body.id}/access`, admin, 'PUT', { access: [] });
  expect((await req('/card-compare/cases', jwt)).status).toBe(403);
});
it('MOCK_WB=false with empty tokens uses fixtures and records mock sync without network calls', () => {
  const script = `
    const assert = require('node:assert/strict');
    const http = require('node:http');
    globalThis.fetch = () => { throw Error('Unexpected external request'); };
    const { db } = require('./apps/api/dist/data-source');
    const { AppModule } = require('./apps/api/dist/app');
    const { SyncService } = require('./apps/api/dist/sync/service');
    const { NestFactory } = require('@nestjs/core');
    (async () => {
      await db.initialize();
      const app = await NestFactory.create(AppModule, { logger: false });
      try {
        app.setGlobalPrefix('api');
        await app.listen(0, '127.0.0.1');
        const port = app.getHttpServer().address().port;
        await new Promise((resolve, reject) => {
          http.get('http://127.0.0.1:' + port + '/api/health', (response) => {
            response.resume();
            response.on('end', () => {
              try {
                assert.equal(response.statusCode, 200);
                resolve();
              } catch (error) { reject(error); }
            });
          }).on('error', reject);
        });
        const sync = app.get(SyncService);
        for (const entity of ['products', 'campaigns', 'fullstats']) {
          const run = await sync.run(entity);
          assert.equal(run.status, 'success');
          assert.equal(run.meta.mock, true);
        }
        console.log('PASS: empty tokens use mock; 3 sync runs recorded; no network');
      } finally {
        await app.close();
        await db.destroy();
      }
    })().catch(() => process.exit(1));
  `;
  const output = execFileSync(process.execPath, ['-e', script], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      MOCK_WB: 'false',
      WB_CONTENT_TOKEN: '',
      WB_PROMOTION_TOKEN: '',
      CRON_ENABLED: 'false',
    },
    encoding: 'utf8',
  });
  expect(output).toContain('PASS: empty tokens use mock');
});
