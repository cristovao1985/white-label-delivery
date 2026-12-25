import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../db/database.service';
import { ALLOW_PENDING_PASSWORD, AuthUser, KITCHEN_OK, ROLES_KEY, UserRole } from '../common/auth-user';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
    private readonly database: DatabaseService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const [type, token] = String(req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();

    let resellerId: string | undefined;
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; tid?: string; role: UserRole; scope?: string; imp?: string; rsl?: string; pwc?: boolean; rem?: boolean }>(token);
      resellerId = payload.rsl;
      if (!payload.tid || payload.scope) throw new Error('token sem cliente');
      const user: AuthUser = { userId: payload.sub, tenantId: payload.tid!, role: payload.role, ...(payload.imp ? { supportAdminId: payload.imp } : {}), ...(payload.pwc ? { mustChangePassword: true } : {}), ...(payload.rem ? { remember: true } : {}) };
      req.user = user;
    } catch {
      throw new UnauthorizedException();
    }

    // papel, lojas e se a conta continua ativa: lidos do banco a cada requisição
    // (o dono muda o acesso de alguém e vale na hora, sem esperar a sessão acabar)
    const u: AuthUser = req.user;
    const row = await this.database.withTenant({ tenantId: u.tenantId }, async (trx) => {
      // suporte aberto por um revendedor: acaba na hora se o cliente saiu da revenda ou ela foi desativada
      if (resellerId) {
        const ok = await trx.selectFrom('tenants as t').innerJoin('resellers as r', 'r.id', 't.resellerId').select('t.id').where('t.id', '=', u.tenantId).where('r.id', '=', resellerId).where('r.isActive', '=', true).executeTakeFirst();
        if (!ok) return undefined;
      }
      const r = await trx.selectFrom('users').select(['role', 'isActive', 'allStores']).where('id', '=', u.userId).executeTakeFirst();
      if (!r || r.allStores || r.role === 'owner') return r && { ...r, storeIds: undefined };
      const stores = await trx.selectFrom('userStores').select('storeId').where('userId', '=', u.userId).execute();
      return { ...r, storeIds: stores.map((s) => s.storeId) };
    });
    if (!row?.isActive) throw new UnauthorizedException('Seu acesso foi desativado. Fale com o responsável pela loja.');
    u.role = row.role as UserRole;
    if (row.storeIds && !u.supportAdminId) u.storeIds = row.storeIds;

    // senha de primeiro acesso: o painel fica travado até trocar (conferido aqui, não só na tela)
    if (req.user.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD, [ctx.getHandler(), ctx.getClass()])) {
      throw new ForbiddenException({ message: 'Troque a senha de primeiro acesso para continuar', code: 'PASSWORD_CHANGE_REQUIRED' });
    }

    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.includes(req.user.role)) throw new ForbiddenException('Seu perfil não tem acesso a esta função');
    // cozinha e balcão: só o que for liberado de propósito (o que for criado depois nasce fechado para eles)
    const role: UserRole = req.user.role;
    if (
      (role === 'kitchen' || role === 'counter') &&
      !roles?.includes(role) &&
      !this.reflector.getAllAndOverride<boolean>(KITCHEN_OK, [ctx.getHandler(), ctx.getClass()]) &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD, [ctx.getHandler(), ctx.getClass()])
    ) {
      throw new ForbiddenException(role === 'kitchen' ? 'A cozinha só vê e imprime os pedidos' : 'O balcão só lança pedidos e soma itens');
    }
    return true;
  }
}
