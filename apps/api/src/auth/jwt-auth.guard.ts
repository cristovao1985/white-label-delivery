import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ALLOW_PENDING_PASSWORD, AuthUser, ROLES_KEY, UserRole } from '../common/auth-user';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const [type, token] = String(req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();

    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; tid?: string; role: UserRole; scope?: string; imp?: string; pwc?: boolean; rem?: boolean }>(token);
      if (!payload.tid || payload.scope) throw new Error('token sem cliente');
      const user: AuthUser = { userId: payload.sub, tenantId: payload.tid!, role: payload.role, ...(payload.imp ? { supportAdminId: payload.imp } : {}), ...(payload.pwc ? { mustChangePassword: true } : {}), ...(payload.rem ? { remember: true } : {}) };
      req.user = user;
    } catch {
      throw new UnauthorizedException();
    }

    // senha de primeiro acesso: o painel fica travado até trocar (conferido aqui, não só na tela)
    if (req.user.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException({ message: 'Troque a senha de primeiro acesso para continuar', code: 'PASSWORD_CHANGE_REQUIRED' });
    }

    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.includes(req.user.role)) throw new ForbiddenException();
    return true;
  }
}
