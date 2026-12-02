import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import type { AuthUser, UserRole } from '../common/auth-user';
import { DatabaseService } from '../db/database.service';
import { looksLikeEmail, normalizePhone, phoneVariants } from '../common/phone';
import { AccountEmailsService, sha256 } from './account-emails.service';
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, ResetPasswordDto } from './auth.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
    private readonly emails: AccountEmailsService,
  ) {}

  /** Login no painel: o usuário informa o endereço (slug) do negócio, e-mail ou WhatsApp, e a senha. */
  async login(dto: LoginDto) {
    const login = (dto.login ?? dto.email ?? '').trim();
    const phone = looksLikeEmail(login) ? null : normalizePhone(login);
    if (!login || (!looksLikeEmail(login) && !phone)) throw new UnauthorizedException('Credenciais inválidas');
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
        .select(['id', 'role', 'passwordHash', 'mustChangePassword'])
        .$if(!phone, (q) => q.where('email', '=', login))
        .$if(!!phone, (q) => q.where('phone', 'in', phoneVariants(phone!)))
        .where('isActive', '=', true)
        .executeTakeFirst(),
    );
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Credenciais inválidas');
    }
    return this.issueToken(user.id, tenant.id, user.role as UserRole, user.mustChangePassword, dto.remember);
  }

  // ------------------------------------------------------ esqueci minha senha

  /**
   * Envia o link de redefinição. A resposta é sempre a mesma, exista ou não a conta,
   * para não revelar quais e-mails estão cadastrados.
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    const tenant = await this.database.db
      .selectFrom('tenants as t')
      .select(['t.id', 't.slug'])
      .where('t.slug', '=', dto.tenantSlug.trim().toLowerCase())
      .where('t.isActive', '=', true)
      .executeTakeFirst();
    if (!tenant) return { ok: true };

    const user = await this.database.withTenant({ tenantId: tenant.id }, (trx) =>
      trx.selectFrom('users').select(['id', 'name', 'email']).where('email', '=', dto.email.trim()).where('isActive', '=', true).executeTakeFirst(),
    );
    if (!user?.email) return { ok: true };

    await this.emails.sendPasswordReset({ id: tenant.id, slug: tenant.slug }, { ...user, email: user.email });
    return { ok: true };
  }

  /** Confere o link (para a tela mostrar "link expirado" antes de digitar a senha). */
  async checkResetToken(token: string) {
    const row = await this.validToken(token);
    return { valid: !!row };
  }

  /** Troca a senha pelo link do e-mail e entra no painel. */
  async resetPassword(dto: ResetPasswordDto) {
    const row = await this.validToken(dto.token);
    if (!row) throw new BadRequestException('Link inválido ou expirado. Peça um novo em "Esqueci minha senha".');
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.database.withTenant({ tenantId: row.tenantId }, async (trx) => {
      const u = await trx.updateTable('users').set({ passwordHash, mustChangePassword: false }).where('id', '=', row.userId).where('isActive', '=', true).returning(['id', 'role']).executeTakeFirst();
      await trx.updateTable('passwordResetTokens').set({ usedAt: new Date() }).where('id', '=', row.id).execute();
      return u;
    });
    if (!user) throw new BadRequestException('Esta conta está desativada.');
    return this.issueToken(user.id, row.tenantId, user.role as UserRole);
  }

  private async validToken(token: string) {
    if (!token || token.length > 100) return undefined;
    return this.database.db
      .selectFrom('passwordResetTokens')
      .select(['id', 'tenantId', 'userId'])
      .where('tokenHash', '=', sha256(token))
      .where('usedAt', 'is', null)
      .where('expiresAt', '>', new Date())
      .executeTakeFirst();
  }

  // ---------------------------------------------------------- trocar senha

  /** Troca a própria senha no painel (pede a senha atual). */
  async changePassword(user: AuthUser, dto: ChangePasswordDto) {
    if (user.supportAdminId) throw new ForbiddenException('No modo suporte não é possível trocar a senha do cliente. Use "Redefinir senha" na plataforma.');
    await this.database.withTenant(user, async (trx) => {
      const row = await trx.selectFrom('users').select('passwordHash').where('id', '=', user.userId).executeTakeFirstOrThrow();
      if (!(await bcrypt.compare(dto.currentPassword, row.passwordHash))) throw new BadRequestException('A senha atual está incorreta');
      if (dto.newPassword === dto.currentPassword) throw new BadRequestException('A nova senha precisa ser diferente da atual');
      await trx.updateTable('users').set({ passwordHash: await bcrypt.hash(dto.newPassword, 10), mustChangePassword: false }).where('id', '=', user.userId).execute();
    });
    // token novo, já sem a trava de senha de primeiro acesso
    return { ok: true, ...(await this.issueToken(user.userId, user.tenantId, user.role, false, user.remember)) };
  }

  /**
   * Sessão do painel: 60 dias com "Manter conectado", 12 horas sem.
   * Sem a escolha (versões antigas do painel, link de senha), fica o padrão de 7 dias.
   */
  private async issueToken(userId: string, tenantId: string, role: UserRole, mustChangePassword = false, remember?: boolean) {
    const expiresIn = remember === undefined ? '7d' : remember ? '60d' : '12h';
    const accessToken = await this.jwt.signAsync({ sub: userId, tid: tenantId, role, ...(mustChangePassword ? { pwc: true } : {}), ...(remember ? { rem: true } : {}) }, { expiresIn });
    return { accessToken, tenantId, role, mustChangePassword };
  }
}
