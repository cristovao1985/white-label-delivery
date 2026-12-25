import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { sql } from 'kysely';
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

  /** Em quais negócios ativos este e-mail ou WhatsApp tem acesso. */
  private async findLogins(email: string | null, phones: string[]) {
    const { rows } = await sql<{ tenantId: string; userId: string; slug: string; name: string }>`
      SELECT tenant_id AS "tenantId", user_id AS "userId", tenant_slug AS slug, tenant_name AS name FROM find_logins(${email}, ${phones}::text[])`.execute(this.database.db);
    return rows;
  }

  /**
   * Login no painel: e-mail ou WhatsApp e a senha. O negócio é achado pelo login; se a mesma senha
   * valer em mais de um, devolve a lista para a pessoa escolher (só depois da senha certa).
   */
  async login(dto: LoginDto) {
    const login = (dto.login ?? dto.email ?? '').trim();
    const phone = looksLikeEmail(login) ? null : normalizePhone(login);
    if (!login || (!looksLikeEmail(login) && !phone)) throw new UnauthorizedException('Credenciais inválidas');
    const wanted = dto.tenantSlug?.trim().toLowerCase();
    const found = (await this.findLogins(phone ? null : login, phone ? phoneVariants(phone) : [])).filter((f) => !wanted || f.slug === wanted);
    const matches = (
      await Promise.all(
        found.map(async (f) => {
          const user = await this.database.withTenant({ tenantId: f.tenantId }, (trx) =>
            trx.selectFrom('users').select(['id', 'role', 'passwordHash', 'mustChangePassword']).where('id', '=', f.userId).executeTakeFirst(),
          );
          return user && (await bcrypt.compare(dto.password, user.passwordHash)) ? { ...f, user } : null;
        }),
      )
    ).filter((m) => m !== null);
    if (!matches.length) throw new UnauthorizedException('E-mail, WhatsApp ou senha incorretos');
    if (new Set(matches.map((m) => m.tenantId)).size > 1) return { choose: matches.map(({ slug, name }) => ({ slug, name })) };
    const [{ tenantId, user }] = matches;
    return this.issueToken(user.id, tenantId, user.role as UserRole, user.mustChangePassword, dto.remember);
  }

  // ------------------------------------------------------ esqueci minha senha

  /**
   * Envia o link de redefinição. A resposta é sempre a mesma, exista ou não a conta,
   * para não revelar quais e-mails estão cadastrados.
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    // mesmo e-mail em mais de um negócio: um link para cada, com o nome do negócio no e-mail
    for (const f of await this.findLogins(dto.email.trim(), [])) {
      const user = await this.database.withTenant({ tenantId: f.tenantId }, (trx) => trx.selectFrom('users').select(['id', 'name', 'email']).where('id', '=', f.userId).executeTakeFirst());
      if (user?.email) await this.emails.sendPasswordReset({ id: f.tenantId, slug: f.slug }, { ...user, email: user.email });
    }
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
