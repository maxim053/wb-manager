import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const {
  readRows,
  preview,
  importRows,
  numberValue,
  dateValue,
} = require('../dist/card-compare/parser.js');
const {
  analyze,
  delta,
  proportion,
} = require('../dist/card-compare/analysis.js');
const { selectCandidates } = require('../dist/card-compare/selection.js');
const fixture = (name: string) =>
  readFile(new URL('./fixtures/card-compare/' + name, import.meta.url));
describe('Card compare parser and analysis', () => {
  it('CSV/XLSX/ZIP handle merged headers, totals, percentages and dates', async () => {
    for (const name of ['period-a.csv', 'period-b.xlsx', 'period-a.zip']) {
      const bytes = await fixture(name);
      const p = await preview(bytes, name);
      expect(p.status).toBe('pending');
      const rows = await readRows(bytes, name);
      const r = importRows(
        rows,
        p.proposed_mapping,
        p.header_row,
        p.header_depth,
      );
      expect(r.items.length).toBe(2);
      expect(r.items[0].nm_id).toBe('100000003');
      expect(r.items[0].price).toBe(1299.5);
      expect(r.items[0].ctr).toBeCloseTo(name.includes('b.') ? 7 : 5);
      expect(r.items[0].raw.period_from).toBe(
        name.includes('b.') ? '2026-12-08' : '2026-12-01',
      );
    }
    expect(numberValue('1\u202f234,50 %')).toBe(1234.5);
    expect(dateValue('31/12/2026')).toBe('2026-12-31');
    expect(dateValue('31.02.2026')).toBeNull();
  });
  it('unknown headers remain manual; invalid identifiers are never invented', async () => {
    const p = await preview(await fixture('manual.csv'), 'manual.csv');
    expect(p.status).toBe('manual');
    expect(p.proposed_mapping.nm_id).toBeUndefined();
    const r = importRows(
      [['nm'], ['abc'], ['Итого'], ['100000003']],
      { nm_id: 0 },
      0,
      1,
    );
    expect(r.items.map((x: any) => x.nm_id)).toEqual(['100000003']);
    expect(r.warnings.length).toBe(1);
  });
  it('deltas, unequal periods, SEO, novelty and Wilson/z', () => {
    expect(delta(100, 120)).toBe(20);
    expect(delta(5, 7, true)).toBe(2);
    expect(delta(0, 10)).toBeNull();
    const c = {
      nm_id: '100000003',
      period_a_from: '2026-12-01',
      period_a_to: '2026-12-07',
      period_b_from: '2026-12-08',
      period_b_to: '2026-12-14',
    };
    const a = {
        nm_id: c.nm_id,
        side: 'a',
        shows: 10000,
        clicks: 500,
        raw: { name: 'A' },
      },
      b = {
        nm_id: c.nm_id,
        side: 'b',
        shows: 12000,
        clicks: 840,
        raw: { name: 'B' },
      };
    const r = analyze(c, [a, b]);
    expect(r.status).toBe('ready');
    expect(
      r.rows[0].metrics.find((x: any) => x.metric === 'ctr').delta,
    ).toBeCloseTo(2);
    expect(r.rows[0].seo[0].changed).toBe(true);
    expect(r.rows[0].tests.ctr.p_value).toBeLessThan(0.05);
    expect(proportion(50, 1000, 70, 1000).a.ci_low).toBeCloseTo(3.81, 1);
    expect(proportion(1, 10, 2, 10).status).toBe('insufficient');
    const unequal = analyze({ ...c, period_b_to: '2026-12-31' }, [a, b]);
    expect(unequal.comparable).toBe(false);
    expect(unequal.rows[0].metrics.every((x: any) => x.delta === null)).toBe(
      true,
    );
    expect(analyze(c, [b]).status).toBe('insufficient');
  });
  it('selection balances 5/5, removes colors/prints, backpacks, seasons and completed cases', () => {
    const own = {
      nm_id: '1',
      name: 'Худи хлопковое',
      raw: { season: 'winter' },
    };
    const candidates = Array.from({ length: 12 }, (_, i) => ({
      nm_id: String(i + 10),
      name: 'Худи хлопковое модель ' + i,
      raw: {
        model_id: String(i),
        legal_entity: i < 6 ? 'ООО A' : 'ООО B',
        season: 'winter',
      },
    }));
    candidates.push(
      { ...candidates[0], nm_id: '99' },
      {
        ...candidates[0],
        nm_id: '100',
        name: 'Рюкзак худи',
        raw: { ...candidates[0].raw, model_id: 'bad' },
      },
      {
        ...candidates[0],
        nm_id: '101',
        raw: { ...candidates[0].raw, model_id: 'summer', season: 'summer' },
      },
    );
    const r = selectCandidates(own, candidates, ['10']);
    expect(r.items.length).toBe(10);
    expect(r.balanced).toBe(true);
    expect(r.items.filter((x: any) => x.legal_entity === 'ООО A').length).toBe(
      5,
    );
    expect(r.items.every((x: any) => x.reason)).toBe(true);
    expect(
      r.items.some((x: any) => ['10', '100', '101'].includes(x.nm_id)),
    ).toBe(false);
    expect(selectCandidates(own, []).message).toBe(
      'Подходящих конкурентов нет',
    );
  });
});
describe('Card compare API + extension fallback', () => {
  let db: any,
    app: any,
    base: string,
    token: string,
    uid: string,
    caseId: string,
    uploadDir: string;
  async function req(route: string, method = 'GET', body?: any) {
    const r = await fetch(base + route, {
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
    uploadDir = await mkdtemp(path.join(tmpdir(), 'compare-test-'));
    process.env.CARD_COMPARE_UPLOAD_DIR = uploadDir;
    ({ db } = require('../dist/data-source.js'));
    await db.initialize();
    await db.runMigrations();
    await require('../dist/seed.js').seed();
    app = await require('@nestjs/core').NestFactory.create(
      require('../dist/app.js').AppModule,
      { logger: false },
    );
    app.setGlobalPrefix('api');
    await app.listen(0, '0.0.0.0');
    base = (await app.getUrl()) + '/api';
    token = (
      await req('/auth/login', 'POST', {
        email: process.env.ADMIN_EMAIL,
        password: process.env.ADMIN_PASSWORD,
      })
    ).body.accessToken;
    const u = await req('/users', 'POST', {
      email: 'compare-test@example.test',
      name: 'Compare tests',
      password: 'Compare-Test-Only-2026!',
      role: 'user',
    });
    uid = u.body.id;
    token = (
      await req('/auth/login', 'POST', {
        email: 'compare-test@example.test',
        password: 'Compare-Test-Only-2026!',
      })
    ).body.accessToken;
  }, 30000);
  afterAll(async () => {
    if (caseId)
      await db.query('DELETE FROM card_compare_cases WHERE id=$1', [caseId]);
    if (uid) await db.query('DELETE FROM users WHERE id=$1', [uid]);
    await app?.close();
    await db?.destroy();
    await rm(uploadDir, { recursive: true, force: true });
    delete process.env.CARD_COMPARE_UPLOAD_DIR;
  });
  it('no access 403; view cannot create/update/upload; edit creates', async () => {
    expect((await req('/card-compare/cases')).status).toBe(403);
    await db.query(
      "INSERT INTO user_module_access VALUES($1,'card_compare','view')",
      [uid],
    );
    expect((await req('/card-compare/cases')).status).toBe(200);
    expect(
      (await req('/card-compare/cases', 'POST', { name: 'Case' })).status,
    ).toBe(403);
    await db.query(
      "UPDATE user_module_access SET level='edit' WHERE user_id=$1 AND module_code='card_compare'",
      [uid],
    );
    const r = await req('/card-compare/cases', 'POST', {
      name: 'Кружка: A/B',
      nm_id: '100000003',
      legal_entity: 'ООО Тест',
      period_a_from: '2026-12-01',
      period_a_to: '2026-12-07',
      period_b_from: '2026-12-08',
      period_b_to: '2026-12-14',
      competitors: [{ nm_id: '100000101', name: 'Кружка конкурента' }],
    });
    expect(r.status).toBe(201);
    caseId = r.body.id;
    await db.query(
      "UPDATE user_module_access SET level='view' WHERE user_id=$1 AND module_code='card_compare'",
      [uid],
    );
    expect(
      (
        await req(`/card-compare/cases/${caseId}`, 'PATCH', {
          status: 'completed',
        })
      ).status,
    ).toBe(403);
    expect(
      (await req(`/card-compare/cases/${caseId}/files`, 'POST', new FormData()))
        .status,
    ).toBe(403);
    await db.query(
      "UPDATE user_module_access SET level='edit' WHERE user_id=$1 AND module_code='card_compare'",
      [uid],
    );
  });
  it('uploads preserve originals, preview/confirm is idempotent and produces A/B report', async () => {
    for (const [name, side] of [
      ['period-a.csv', 'a'],
      ['period-b.xlsx', 'b'],
    ]) {
      const bytes = await fixture(name);
      const body = new FormData();
      body.append('file', new Blob([bytes]), name);
      const up = await req(`/card-compare/cases/${caseId}/files`, 'POST', body);
      expect(up.status).toBe(201);
      expect(up.body.parsed_status).toBe('pending');
      expect(await readFile(up.body.stored_path)).toEqual(bytes);
      const mapping = up.body.parsed_meta;
      const confirm = {
        side,
        mapping: mapping.proposed_mapping,
        header_row: mapping.header_row,
        header_depth: mapping.header_depth,
      };
      expect(
        (
          await req(
            `/card-compare/cases/${caseId}/files/${up.body.id}/confirm`,
            'POST',
            confirm,
          )
        ).status,
      ).toBe(201);
      expect(
        (
          await req(
            `/card-compare/cases/${caseId}/files/${up.body.id}/confirm`,
            'POST',
            confirm,
          )
        ).status,
      ).toBe(201);
      const duplicate = await req(
        `/card-compare/cases/${caseId}/files`,
        'POST',
        body,
      );
      expect(duplicate.body.id).toBe(up.body.id);
      expect(duplicate.body.duplicate).toBe(true);
    }
    const c = await req(`/card-compare/cases/${caseId}`);
    expect(c.body.items.length).toBe(4);
    expect(c.body.files.length).toBe(2);
    const r = await req(`/card-compare/cases/${caseId}/report`);
    expect(r.body.status).toBe('ready');
    expect(
      r.body.rows[0].metrics.find((m: any) => m.metric === 'ctr').delta,
    ).toBeCloseTo(2);
  });
  it('competitors exclusion, status, selection are scoped and persist', async () => {
    const added = await req(
      `/card-compare/cases/${caseId}/competitors`,
      'POST',
      { nm_id: '100000102', name: 'Кружка новая', kind: 'indirect' },
    );
    expect(added.status).toBe(201);
    expect(
      (
        await req(
          `/card-compare/cases/${caseId}/competitors/${added.body.id}`,
          'PATCH',
          {},
        )
      ).status,
    ).toBe(400);
    const exclude = await req(
      `/card-compare/cases/${caseId}/competitors/${added.body.id}`,
      'DELETE',
      { exclude_reason: 'Рюкзак, другая категория' },
    );
    expect(exclude.body.is_excluded).toBe(true);
    expect(
      (
        await req(`/card-compare/cases/${caseId}`, 'PATCH', {
          status: 'completed',
          changes: 'Новая обложка',
          conclusion: 'Проверить эффект',
          next_step: 'Повторить через месяц',
        })
      ).status,
    ).toBe(200);
    const before = (
      await db.query('SELECT count(*) FROM card_compare_cases')
    )[0].count;
    const s = await req(`/card-compare/cases/${caseId}/selection`, 'POST');
    expect(s.status).toBe(201);
    expect(s.body).toHaveProperty('items');
    expect(
      (await db.query('SELECT count(*) FROM card_compare_cases'))[0].count,
    ).toBe(before);
    expect(
      (await req(`/card-compare/cases/${caseId}/report`)).body.conclusion,
    ).toBe('Проверить эффект');
  });
  it('unrecognized format supports manual mapping and deletion; extension fallback sends to actual API', async () => {
    const { uploadFile } = await import('../../../extension/shared.js');
    const f = new File([await fixture('manual.csv')], 'manual.csv');
    const result = await uploadFile(
      {
        apiUrl: base.replace('/api', '').replace('0.0.0.0', 'localhost'),
        token,
        caseId,
      },
      f,
    );
    expect(result.parsed_status).toBe('manual');
    expect(
      (
        await req(
          `/card-compare/cases/${caseId}/files/${result.id}/confirm`,
          'POST',
          { side: 'a', mapping: { shows: 1 } },
        )
      ).status,
    ).toBe(400);
    const confirmed = await req(
      `/card-compare/cases/${caseId}/files/${result.id}/confirm`,
      'POST',
      { side: 'a', mapping: { nm_id: 0, shows: 1, clicks: 2 } },
    );
    expect(confirmed.body.parsed_status).toBe('parsed');
    expect(
      (await req(`/card-compare/cases/${caseId}/files/${result.id}`, 'DELETE'))
        .status,
    ).toBe(200);
    expect(
      (
        await db.query('SELECT * FROM card_compare_items WHERE file_id=$1', [
          result.id,
        ])
      ).length,
    ).toBe(0);
    await expect(readFile(result.stored_path)).rejects.toThrow();
  });
  it('migration reverts and reapplies on its own schema', async () => {
    const {
      CardCompare1730000004000,
    } = require('../dist/migrations/1730000004000-CardCompare.js');
    const q = db.createQueryRunner();
    await q.connect();
    await q.startTransaction();
    try {
      await new CardCompare1730000004000().down(q);
      await new CardCompare1730000004000().up(q);
      expect(
        (await q.query('SELECT count(*) FROM card_compare_cases'))[0].count,
      ).toBe('0');
    } finally {
      await q.rollbackTransaction();
      await q.release();
    }
    expect((await req(`/card-compare/cases/${caseId}`)).status).toBe(200);
  });
});
it('MV3 manifest and packaged JavaScript are valid', async () => {
  const extension = path.resolve('extension');
  const m = JSON.parse(
    await readFile(path.join(extension, 'manifest.json'), 'utf8'),
  );
  expect(m.manifest_version).toBe(3);
  expect(m.permissions).toEqual([
    'downloads',
    'storage',
    'activeTab',
    'scripting',
  ]);
  expect(m.host_permissions).toContain('http://localhost:3100/*');
  execFileSync(process.execPath, [path.join(extension, 'build.mjs')]);
  for (const f of [
    m.background.service_worker,
    m.action.default_popup,
    ...m.content_scripts[0].js,
  ])
    expect(
      (await readFile(path.join(extension, 'dist', f))).length,
    ).toBeGreaterThan(0);
});
