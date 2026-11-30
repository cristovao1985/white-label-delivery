import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import type { UserRole } from '../common/auth-user';
import { DatabaseService } from '../db/database.service';
import { LoginDto, SignupDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
  ) {}

  /** Cria um novo cliente white label (tenant) com seu usuário dono. */
  async signup(dto: SignupDto) {
    const exists = await this.database.db
      .selectFrom('tenants')
      .select('id')
      .where('slug', '=', dto.slug)
      .executeTakeFirst();
    if (exists) throw new ConflictException('Este endereço já está em uso');

    const tenantId = randomUUID();
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.database.withTenant({ tenantId }, async (trx) => {
      await trx.insertInto('tenants').values({ id: tenantId, name: dto.businessName, slug: dto.slug }).execute();
      await trx.insertInto('tenantBranding').values({ tenantId, displayName: dto.businessName }).execute();
      return trx
        .insertInto('users')
        .values({ tenantId, name: dto.ownerName, email: dto.email, passwordHash, role: 'owner' })
        .returning(['id', 'role'])
        .executeTakeFirstOrThrow();
    });
    return this.issueToken(user.id, tenantId, user.role as UserRole);
  }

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
