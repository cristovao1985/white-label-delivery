import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DatabaseService } from '../db/database.service';

export interface PlatformAdmin {
  adminId: string;
}

export const CurrentAdmin = createParamDecorator((_: unknown, ctx: ExecutionContext): PlatformAdmin => ctx.switchToHttp().getRequest().admin);

/**
 * Rotas da plataforma: só token emitido no login da plataforma (scope 'platform').
 * Confere no banco a cada chamada, para que desativar um administrador tenha efeito na hora.
 */
@Injectable()
export class PlatformAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly database: DatabaseService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const [type, token] = String(req.headers.authorization ?? '').split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();
    let adminId: string;
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; scope?: string }>(token);
      if (payload.scope !== 'platform') throw new Error('escopo');
      adminId = payload.sub;
    } catch {
      throw new UnauthorizedException();
    }
    const admin = await this.database.db.selectFrom('platformAdmins').select('id').where('id', '=', adminId).where('isActive', '=', true).executeTakeFirst();
    if (!admin) throw new UnauthorizedException();
    req.admin = { adminId } satisfies PlatformAdmin;
    return true;
  }
}
