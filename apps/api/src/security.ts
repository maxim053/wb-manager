import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  ForbiddenException,
  Inject,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Request } from 'express';
import { db } from './data-source';
export type User = {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
  position: string | null;
  is_active: boolean;
  token_version: number;
};
export type AuthRequest = Request & { user: User };
export const Public = () => SetMetadata('public', true);
export const Roles = (...roles: string[]) => SetMetadata('roles', roles);
export const RequirePermission = (code: string, level: 'view' | 'edit') =>
  SetMetadata('permission', { code, level });
export const safeUser = (u: User) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  position: u.position,
  is_active: u.is_active,
});
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private reflector: Reflector,
    @Inject(JwtService) private jwt: JwtService,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    if (
      this.reflector.getAllAndOverride('public', [
        ctx.getHandler(),
        ctx.getClass(),
      ])
    )
      return true;
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new UnauthorizedException();
    let payload;
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException();
    }
    const [u] = await db.query('SELECT * FROM users WHERE id=$1', [
      payload.sub,
    ]);
    if (!u?.is_active || u.token_version !== payload.ver)
      throw new UnauthorizedException();
    req.user = u;
    return true;
  }
}
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private reflector: Reflector) {}
  canActivate(ctx: ExecutionContext) {
    const roles = this.reflector.getAllAndOverride<string[]>('roles', [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (
      roles &&
      !roles.includes(ctx.switchToHttp().getRequest<AuthRequest>().user?.role)
    )
      throw new ForbiddenException();
    return true;
  }
}
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(@Inject(Reflector) private reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext) {
    const p = this.reflector.getAllAndOverride<{ code: string; level: string }>(
      'permission',
      [ctx.getHandler(), ctx.getClass()],
    );
    if (!p) return true;
    const u = ctx.switchToHttp().getRequest<AuthRequest>().user;
    if (u.role === 'admin') return true;
    const [a] = await db.query(
      'SELECT level FROM user_module_access WHERE user_id=$1 AND module_code=$2',
      [u.id, p.code],
    );
    if (!a || (p.level === 'edit' && a.level !== 'edit'))
      throw new ForbiddenException();
    return true;
  }
}
