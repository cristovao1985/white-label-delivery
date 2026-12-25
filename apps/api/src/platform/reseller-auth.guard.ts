import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../db/database.service';
import { RESELLER_SCOPE } from './resellers.service';

export interface ResellerUser {
  resellerId: string;
}
export const CurrentReseller = createParamDecorator((_: unknown, ctx: ExecutionContext): ResellerUser => ctx.switchToHttp().getRequest().reseller);

const PENDING_OK = 'reseller:pending-password';
/** rota liberada mesmo com a senha provisória */
export const PendingPasswordOk = () => SetMetadata(PENDING_OK, true);

/** Painel do revendedor: confere no banco a cada chamada (desativar ou trocar a senha vale na hora). */
@Injectable()
export class ResellerAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly database: DatabaseService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const [type, token] = String(req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();
    const payload = await this.jwt.verifyAsync<{ sub: string; scope?: string; ver?: number }>(token).catch(() => null);
    if (payload?.scope !== RESELLER_SCOPE) throw new UnauthorizedException();
    const r = await this.database.db.selectFrom('resellers').select(['id', 'sessionVersion', 'mustChangePassword']).where('id', '=', payload.sub).where('isActive', '=', true).executeTakeFirst();
    if (!r || r.sessionVersion !== payload.ver) throw new UnauthorizedException();
    if (r.mustChangePassword && !this.reflector.getAllAndOverride<boolean>(PENDING_OK, [ctx.getHandler()])) throw new ForbiddenException('Crie a sua senha para continuar');
    req.reseller = { resellerId: r.id } satisfies ResellerUser;
    return true;
  }
}
