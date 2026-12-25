import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { db } = require('../dist/data-source.js');
const { seed } = require('../dist/seed.js');
const { AppModule } = require('../dist/app.js');
const { NestFactory } = require('@nestjs/core');
let app: any, base: string, admin: string, manager: string, id: string;
async function request(
  path: string,
  token?: string,
  method = 'GET',
  body?: unknown,
) {
  const r = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: r.status === 204 ? null : await r.json() };
}
describe('API / PostgreSQL integration', () => {
  beforeAll(async () => {
    await db.initialize();
    await db.runMigrations();
    await seed();
    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('api');
    await app.listen(0, '0.0.0.0');
    base = (await app.getUrl()) + '/api';
  }, 30000);
  afterAll(async () => {
    vi.restoreAllMocks();
    if (id) await db.query('DELETE FROM users WHERE id=$1', [id]);
    await db.query("DELETE FROM products WHERE nm_id='100000004'");
    const [managerUser] = await db.query(
      "SELECT id FROM users WHERE email='manager@example.test'",
    );
    if (managerUser) {
      await db.query('DELETE FROM user_module_access WHERE user_id=$1', [
        managerUser.id,
      ]);
      for (const [code, level] of [
        ['products', 'view'],
        ['ab_tests', 'edit'],
        ['card_compare', 'edit'],
      ])
        await db.query('INSERT INTO user_module_access VALUES($1,$2,$3)', [
          managerUser.id,
          code,
          level,
        ]);
    }
    await app?.close();
    if (db.isInitialized) await db.destroy();
  });
  it('seed is idempotent and preserves edited grants', async () => {
    const before = await db.query('SELECT id,email FROM users ORDER BY email');
    await seed();
    expect(await db.query('SELECT id,email FROM users ORDER BY email')).toEqual(
      before,
    );
    expect((await db.query('SELECT * FROM modules')).length).toBe(5);
    expect((await db.query('SELECT * FROM user_module_access')).length).toBe(3);
  });
  it('health reports actual DB success and failure', async () => {
    expect(await request('/health')).toEqual({
      status: 200,
      body: { status: 'ok', db: 'ok' },
    });
    const spy = vi
      .spyOn(db, 'query')
      .mockRejectedValueOnce(new Error('offline'));
    expect((await request('/health')).status).toBe(503);
    spy.mockRestore();
  });
  it('login 401; me requires bearer; successful login excludes hash', async () => {
    expect((await request('/auth/me')).status).toBe(401);
    expect(
      (
        await request('/auth/login', undefined, 'POST', {
          email: 'manager@example.test',
          password: 'incorrect',
        })
      ).status,
    ).toBe(401);
    const a = await request('/auth/login', undefined, 'POST', {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    expect(a.status).toBe(200);
    admin = a.body.accessToken;
    const m = await request('/auth/login', undefined, 'POST', {
      email: 'MANAGER@example.test',
      password: 'Manager-Dev-Only-2026!',
    });
    expect(m.status).toBe(200);
    manager = m.body.accessToken;
    expect(m.body.user).not.toHaveProperty('password_hash');
    expect((await request('/auth/me', manager)).status).toBe(200);
  });
  it('users routes require admin; admin creates user and audit', async () => {
    expect((await request('/users', manager)).status).toBe(403);
    expect((await request('/users', manager, 'POST', {})).status).toBe(403);
    expect((await request('/users', admin)).status).toBe(200);
    const r = await request('/users', admin, 'POST', {
      email: 'integration@example.test',
      name: 'Тест',
      role: 'user',
      password: 'Integration-Password-2026!',
    });
    expect(r.status).toBe(201);
    id = r.body.id;
    expect(r.body).not.toHaveProperty('password_hash');
    expect(
      (
        await db.query(
          "SELECT * FROM audit_log WHERE entity_id=$1 AND action='user.create'",
          [id],
        )
      ).length,
    ).toBe(1);
  });
  it('view permits GET, denies edit; edit grants immediately', async () => {
    const login = await request('/auth/login', undefined, 'POST', {
      email: 'integration@example.test',
      password: 'Integration-Password-2026!',
    });
    manager = login.body.accessToken;
    expect((await request('/ab-tests', manager)).status).toBe(403);
    expect(
      (
        await request(`/users/${id}/access`, admin, 'PUT', {
          access: [{ module_code: 'ab_tests', level: 'view' }],
        })
      ).status,
    ).toBe(200);
    expect((await request('/ab-tests', manager)).status).toBe(200);
    expect((await request('/ab-tests', manager, 'POST')).status).toBe(403);
    await request(`/users/${id}/access`, admin, 'PUT', {
      access: [{ module_code: 'ab_tests', level: 'edit' }],
    });
    expect((await request('/ab-tests', manager, 'POST')).status).toBe(400);
    const audit = await db.query(
      "SELECT * FROM audit_log WHERE entity_id=$1 AND action='access.replace'",
      [id],
    );
    expect(audit.length).toBe(2);
    expect(JSON.stringify(audit)).not.toContain('password');
  });
  it('rejects unknown modules, duplicate grants and grants for admin', async () => {
    expect(
      (
        await request(`/users/${id}/access`, admin, 'PUT', {
          access: [{ module_code: 'unknown', level: 'view' }],
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(`/users/${id}/access`, admin, 'PUT', {
          access: [
            { module_code: 'products', level: 'view' },
            { module_code: 'products', level: 'edit' },
          ],
        })
      ).status,
    ).toBe(400);
    const me = await request('/auth/me', admin);
    expect(
      (
        await request(`/users/${me.body.id}/access`, admin, 'PUT', {
          access: [],
        })
      ).status,
    ).toBe(400);
  });
  it('role change applies to existing JWT, deactivation immediately denies it', async () => {
    const promoted = await request(`/users/${id}`, admin, 'PATCH', {
      role: 'admin',
    });
    expect(promoted).toMatchObject({
      status: 200,
      body: { id, role: 'admin' },
    });
    expect(promoted.body).not.toHaveProperty('password_hash');
    const [roleAudit] = await db.query(
      "SELECT * FROM audit_log WHERE entity_id=$1 AND action='user.role'",
      [id],
    );
    expect(roleAudit.before).toEqual({ role: 'user' });
    expect(roleAudit.after).toEqual({ role: 'admin' });
    expect((await request('/users', manager)).status).toBe(200);
    await request(`/users/${id}`, admin, 'PATCH', { is_active: false });
    expect((await request('/auth/me', manager)).status).toBe(401);
    await request(`/users/${id}`, admin, 'PATCH', {
      is_active: true,
      role: 'user',
    });
    expect((await request('/users', manager)).status).toBe(403);
  });
  it('logout revokes old token', async () => {
    expect((await request('/auth/logout', manager, 'POST')).status).toBe(204);
    expect((await request('/auth/me', manager)).status).toBe(401);
  });
  it('profile/password persist and password change revokes sessions', async () => {
    const login = await request('/auth/login', undefined, 'POST', {
      email: 'integration@example.test',
      password: 'Integration-Password-2026!',
    });
    const token = login.body.accessToken;
    const profile = await request('/auth/profile', token, 'PATCH', {
      name: 'Новое имя',
      position: 'Тестировщик',
    });
    expect(profile).toMatchObject({ status: 200, body: { name: 'Новое имя' } });
    expect(
      (
        await request('/auth/password', token, 'PUT', {
          currentPassword: 'wrong',
          newPassword: 'New-Password-2026!',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request('/auth/password', token, 'PUT', {
          currentPassword: 'Integration-Password-2026!',
          newPassword: 'New-Password-2026!',
        })
      ).status,
    ).toBe(204);
    expect((await request('/auth/me', token)).status).toBe(401);
    expect(
      (
        await request('/auth/login', undefined, 'POST', {
          email: 'integration@example.test',
          password: 'New-Password-2026!',
        })
      ).status,
    ).toBe(200);
  });
  it('products create, conflict, search, refresh and permissions', async () => {
    const { WbContentClient } = require('../dist/wb/content.client.js');
    const fixture = require('../dist/wb/fixtures/card.json');
    vi.spyOn(app.get(WbContentClient), 'getCardByNmId').mockImplementation(
      async (nm: string) => {
        if (nm === '100000004')
          return { ...fixture, nmID: 100000004, vendorCode: 'POST-ONLY' };
        throw new (require('../dist/wb/transport.js').WbError)(
          'WB_NOT_FOUND',
          'Товар не найден',
        );
      },
    );
    const result = await request('/products', admin, 'POST', {
      nm_id: '100000004',
    });
    expect(result.status).toBe(201);
    const pid = result.body.id;
    expect(
      (await request('/products', admin, 'POST', { nm_id: '100000004' }))
        .status,
    ).toBe(409);
    expect(
      (await request('/products?search=POST-ONLY', admin)).body.total,
    ).toBe(1);
    expect(
      (await request('/products', admin, 'POST', { nm_id: '999' })).status,
    ).toBe(404);
    await db.query(
      "UPDATE products SET fetched_at=now()-interval '2 days' WHERE id=$1",
      [pid],
    );
    const refreshed = await request(`/products/${pid}/refresh`, admin, 'POST');
    expect(refreshed.status).toBe(201);
    expect(Date.now() - Date.parse(refreshed.body.fetched_at)).toBeLessThan(
      5000,
    );
    const login = await request('/auth/login', undefined, 'POST', {
      email: 'manager@example.test',
      password: 'Manager-Dev-Only-2026!',
    });
    const token = login.body.accessToken;
    const uid = login.body.user.id;
    expect((await request('/products', token)).status).toBe(200);
    expect(
      (await request('/products', token, 'POST', { nm_id: '100000004' }))
        .status,
    ).toBe(403);
    expect(
      (await request(`/products/${pid}/refresh`, token, 'POST')).status,
    ).toBe(403);
    await request(`/users/${uid}/access`, admin, 'PUT', {
      access: [{ module_code: 'products', level: 'edit' }],
    });
    expect(
      (await request(`/products/${pid}/refresh`, token, 'POST')).status,
    ).toBe(201);
    await request(`/users/${uid}/access`, admin, 'PUT', { access: [] });
    expect((await request('/products', token)).status).toBe(403);
  });
  it('login is limited to 10 attempts per minute per IP', async () => {
    let r;
    for (let i = 0; i < 11; i++)
      r = await request('/auth/login', undefined, 'POST', {
        email: 'unknown@example.test',
        password: 'wrong',
      });
    expect(r?.status).toBe(429);
  });
});
