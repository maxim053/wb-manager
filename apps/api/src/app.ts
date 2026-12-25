import { CardCompareModule } from './card-compare/module';
import { SyncModule } from './sync/module';
import { CampaignsModule } from './campaigns/module';
import { AbModule } from './ab-tests/module';
import { ProductsModule } from './products/products';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { hash, verify, argon2id } from 'argon2';
import { z } from 'zod';
import { EntityManager } from 'typeorm';
import { db } from './data-source';
import { env } from './env';
import {
  AuthRequest,
  JwtAuthGuard,
  PermissionsGuard,
  Public,
  RequirePermission,
  Roles,
  RolesGuard,
  safeUser,
} from './security';
const password = z.string().min(12).max(128);
const fields = {
  name: z.string().trim().min(1).max(255),
  position: z.string().trim().max(255).nullable(),
  role: z.enum(['admin', 'user']),
};
const createSchema = z
  .object({
    ...fields,
    position: fields.position.optional(),
    email: z
      .email()
      .max(320)
      .transform((v) => v.toLowerCase()),
    password,
  })
  .strict();
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new BadRequestException(r.error.issues);
  return r.data;
}
async function audit(
  em: EntityManager,
  req: AuthRequest,
  type: string,
  id: string,
  action: string,
  before: unknown,
  after: unknown,
) {
  await em.query(
    'INSERT INTO audit_log(user_id,entity_type,entity_id,action,before,after,ip) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [
      req.user.id,
      type,
      id,
      action,
      before === null ? null : JSON.stringify(before),
      after === null ? null : JSON.stringify(after),
      req.ip,
    ],
  );
}
async function getUser(em: EntityManager, id: string, lock = false) {
  const [u] = await em.query(
    'SELECT * FROM users WHERE id=$1' + (lock ? ' FOR UPDATE' : ''),
    [id],
  );
  if (!u) throw new NotFoundException();
  return u;
}
@Controller()
class BaseController {
  @Get('health') @Public() async health() {
    try {
      await db.query('SELECT 1');
      return { status: 'ok', db: 'ok' };
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        db: 'unavailable',
      });
    }
  }
  @Get('modules') async modules(@Req() req: AuthRequest) {
    return req.user.role === 'admin'
      ? db.query("SELECT *, 'edit' AS level FROM modules ORDER BY sort_order")
      : db.query(
          "SELECT m.*,a.level FROM modules m JOIN user_module_access a ON a.module_code=m.code WHERE a.user_id=$1 AND m.code<>'users' ORDER BY sort_order",
          [req.user.id],
        );
  }
  @Get('card-compare') @RequirePermission('card_compare', 'view') compare() {
    return { message: 'Сравнение карточек', cases: '/api/card-compare/cases' };
  }
}
@Controller('auth')
class AuthController {
  constructor(@Inject(JwtService) private jwt: JwtService) {}
  @Post('login')
  @HttpCode(200)
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async login(@Body() body: unknown, @Req() req: AuthRequest) {
    const data = parse(
      z
        .object({
          email: z.email().transform((v) => v.toLowerCase()),
          password: z.string().min(1).max(128),
        })
        .strict(),
      body,
    );
    const [u] = await db.query('SELECT * FROM users WHERE email=$1', [
      data.email,
    ]);
    if (!u?.is_active || !(await verify(u.password_hash, data.password)))
      throw new UnauthorizedException('Неверный email или пароль');
    req.user = u;
    await audit(db.manager, req, 'users', u.id, 'login', null, null);
    return {
      accessToken: await this.jwt.signAsync({
        sub: u.id,
        ver: u.token_version,
      }),
      user: safeUser(u),
    };
  }
  @Get('me') me(@Req() req: AuthRequest) {
    return safeUser(req.user);
  }
  @Post('logout') @HttpCode(204) async logout(@Req() req: AuthRequest) {
    await db.query(
      'UPDATE users SET token_version=token_version+1 WHERE id=$1',
      [req.user.id],
    );
  }
  @Patch('profile') async profile(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    const data = parse(
      z.object({ name: fields.name, position: fields.position }).strict(),
      body,
    );
    return db.transaction(async (em) => {
      const before = await getUser(em, req.user.id, true);
      const [[u]] = await em.query(
        'UPDATE users SET name=$1,position=$2,updated_at=now() WHERE id=$3 RETURNING *',
        [data.name, data.position, req.user.id],
      );
      await audit(
        em,
        req,
        'users',
        u.id,
        'profile.update',
        safeUser(before),
        safeUser(u),
      );
      return safeUser(u);
    });
  }
  @Put('password') @HttpCode(204) async changePassword(
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    const data = parse(
      z
        .object({ currentPassword: z.string().max(128), newPassword: password })
        .strict(),
      body,
    );
    await db.transaction(async (em) => {
      const u = await getUser(em, req.user.id, true);
      if (!(await verify(u.password_hash, data.currentPassword)))
        throw new BadRequestException('Текущий пароль неверен');
      await em.query(
        'UPDATE users SET password_hash=$1,token_version=token_version+1,updated_at=now() WHERE id=$2',
        [await hash(data.newPassword, { type: argon2id }), u.id],
      );
      await audit(em, req, 'users', u.id, 'password.change', null, null);
    });
  }
}
@Controller('users')
@Roles('admin')
class UsersController {
  @Get() async list(@Query() query: unknown) {
    const q = parse(
      z.object({
        search: z.string().max(320).default(''),
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
      }),
      query,
    );
    const pattern = '%' + q.search.replace(/[\\%_]/g, '\\$&') + '%';
    const where = ' WHERE email ILIKE $1 OR name ILIKE $1';
    const [{ count }] = await db.query('SELECT count(*) FROM users' + where, [
      pattern,
    ]);
    const rows = await db.query(
      'SELECT * FROM users' +
        where +
        ' ORDER BY created_at,id LIMIT $2 OFFSET $3',
      [pattern, q.limit, (q.page - 1) * q.limit],
    );
    return {
      items: rows.map(safeUser),
      total: Number(count),
      page: q.page,
      limit: q.limit,
    };
  }
  @Post() async create(@Req() req: AuthRequest, @Body() body: unknown) {
    const d = parse(createSchema, body);
    try {
      return await db.transaction(async (em) => {
        const [u] = await em.query(
          'INSERT INTO users(email,name,role,position,password_hash) VALUES($1,$2,$3,$4,$5) RETURNING *',
          [
            d.email,
            d.name,
            d.role,
            d.position ?? null,
            await hash(d.password, { type: argon2id }),
          ],
        );
        await audit(em, req, 'users', u.id, 'user.create', null, safeUser(u));
        return safeUser(u);
      });
    } catch (e) {
      if ((e as { code: string }).code === '23505')
        throw new ConflictException('Email уже используется');
      throw e;
    }
  }
  @Patch(':id') async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Req() req: AuthRequest,
  ) {
    const d = parse(
      z
        .object({ ...fields, is_active: z.boolean() })
        .partial()
        .strict(),
      body,
    );
    return db.transaction(async (em) => {
      const old = await getUser(em, id, true);
      const next = { ...old, ...d };
      const [[u]] = await em.query(
        'UPDATE users SET name=$1,position=$2,role=$3,is_active=$4,updated_at=now() WHERE id=$5 RETURNING *',
        [next.name, next.position, next.role, next.is_active, id],
      );
      if (old.role !== u.role)
        await em.query('DELETE FROM user_module_access WHERE user_id=$1', [id]);
      await audit(
        em,
        req,
        'users',
        id,
        'user.update',
        safeUser(old),
        safeUser(u),
      );
      for (const key of ['role', 'is_active'] as const)
        if (old[key] !== u[key])
          await audit(
            em,
            req,
            'users',
            id,
            `user.${key}`,
            { [key]: old[key] },
            { [key]: u[key] },
          );
      return safeUser(u);
    });
  }
  @Get(':id/access') async access(@Param('id', ParseUUIDPipe) id: string) {
    await getUser(db.manager, id);
    return db.query(
      'SELECT module_code,level FROM user_module_access WHERE user_id=$1 ORDER BY module_code',
      [id],
    );
  }
  @Put(':id/access') async replace(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    const d = parse(
      z
        .object({
          access: z
            .array(
              z
                .object({
                  module_code: z.string().max(64),
                  level: z.enum(['view', 'edit']),
                })
                .strict(),
            )
            .max(100),
        })
        .strict(),
      body,
    );
    if (new Set(d.access.map((a) => a.module_code)).size !== d.access.length)
      throw new BadRequestException('Повтор модуля');
    return db.transaction(async (em) => {
      const u = await getUser(em, id, true);
      if (u.role !== 'user')
        throw new BadRequestException('У администратора полный доступ');
      const modules = await em.query('SELECT code FROM modules');
      if (
        d.access.some(
          (a) =>
            a.module_code === 'users' ||
            !modules.some((m: { code: string }) => m.code === a.module_code),
        )
      )
        throw new BadRequestException('Недопустимый модуль');
      const before = await em.query(
        'SELECT module_code,level FROM user_module_access WHERE user_id=$1',
        [id],
      );
      await em.query('DELETE FROM user_module_access WHERE user_id=$1', [id]);
      for (const a of d.access)
        await em.query('INSERT INTO user_module_access VALUES($1,$2,$3)', [
          id,
          a.module_code,
          a.level,
        ]);
      await audit(em, req, 'users', id, 'access.replace', before, d.access);
      return d.access;
    });
  }
}
@Module({
  imports: [
    CardCompareModule,
    SyncModule,
    CampaignsModule,
    AbModule,
    ProductsModule,
    JwtModule.register({
      secret: env.JWT_SECRET,
      signOptions: { expiresIn: env.JWT_TTL_SECONDS, algorithm: 'HS256' },
      verifyOptions: { algorithms: ['HS256'] },
    }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 1000 }]),
  ],
  controllers: [BaseController, AuthController, UsersController],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule {}
