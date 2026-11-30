import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import type { UserRole } from '../common/auth-user';
import { DatabaseService } from '../db/database.service';
import { LoginDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
  ) {}

  /** Login no painel: o usuário informa o endereço (slug) do negócio, e-mail e senha. */
  async login(dto: LoginDto) {
    const tenant = await this.database.db
      .selectFrom('tenants')
      .select('id')
      .where('slug', '=', dto.tenantSlug)
      .where('isActive', '=', true)
      .executeTakeFirst();
    if (!tenant) throw new UnauthorizedException('Credenciais inválidas');

    const user = await this.database.withTenant({ tenantId: tenant.id }, (trx) =>
      trx
        .selectFrom('users')
        .select(['id', 'role', 'passwordHash'])
        .where('email', '=', dto.email)
        .where('isActive', '=', true)
        .executeTakeFirst(),
    );
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Credenciais inválidas');
    }
    return this.issueToken(user.id, tenant.id, user.role as UserRole);
  }

  private async issueToken(userId: string, tenantId: string, role: UserRole) {
    const accessToken = await this.jwt.signAsync({ sub: userId, tid: tenantId, role });
    return { accessToken, tenantId, role };
  }
}
