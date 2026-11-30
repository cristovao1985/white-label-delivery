import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import type { AuthUser, UserRole } from '../common/auth-user';
import { DatabaseService } from '../db/database.service';
import { MailService } from '../mail/mail.service';
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, ResetPasswordDto } from './auth.dto';

/** Validade do link de redefinição. */
const RESET_MINUTES = 60;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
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

  // ------------------------------------------------------ esqueci minha senha

  /**
   * Envia o link de redefinição. A resposta é sempre a mesma, exista ou não a conta,
   * para não revelar quais e-mails estão cadastrados.
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    const tenant = await this.database.db
      .selectFrom('tenants as t')
      .leftJoin('tenantBranding as b', 'b.tenantId', 't.id')
      .select(['t.id', 't.slug', 'b.displayName'])
      .where('t.slug', '=', dto.tenantSlug.trim().toLowerCase())
      .where('t.isActive', '=', true)
      .executeTakeFirst();
    if (!tenant) return { ok: true };

    const user = await this.database.withTenant({ tenantId: tenant.id }, (trx) =>
      trx.selectFrom('users').select(['id', 'name', 'email']).where('email', '=', dto.email.trim()).where('isActive', '=', true).executeTakeFirst(),
    );
    if (!user) return { ok: true };

    const token = randomBytes(32).toString('base64url');
    // um link válido por vez: os anteriores deixam de valer
    await this.database.db.deleteFrom('passwordResetTokens').where('userId', '=', user.id).where('usedAt', 'is', null).execute();
    await this.database.db
      .insertInto('passwordResetTokens')
      .values({ tenantId: tenant.id, userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000) })
      .execute();

    const appUrl = (this.config.get<string>('APP_URL') ?? this.config.get<string>('WEB_ORIGIN')?.split(',')[0] ?? 'http://localhost:3000').replace(/\/$/, '');
    const link = `${appUrl}/redefinir-senha?token=${token}`;
    const brand = tenant.displayName ?? tenant.slug;
    try {
      await this.mail.send({
        to: user.email,
        subject: `Redefinir sua senha · ${brand}`,
        text: `Olá, ${user.name.split(' ')[0]}!\n\nRecebemos um pedido para redefinir a senha do painel de ${brand} (endereço: ${tenant.slug}).\n\nCrie uma nova senha por este link (vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez):\n${link}\n\nSe não foi você, ignore este e-mail: sua senha continua a mesma.`,
        html: `<p>Olá, ${escapeHtml(user.name.split(' ')[0])}!</p><p>Recebemos um pedido para redefinir a senha do painel de <strong>${escapeHtml(brand)}</strong> (endereço: ${escapeHtml(tenant.slug)}).</p><p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;border-radius:8px;text-decoration:none">Criar nova senha</a></p><p style="color:#666;font-size:13px">O link vale por ${RESET_MINUTES} minutos e só pode ser usado uma vez. Se não foi você, ignore este e-mail: sua senha continua a mesma.</p>`,
      });
    } catch (e) {
      // não revela falha de envio para quem pediu; fica no log para a plataforma
      this.logger.error(`Falha ao enviar e-mail de redefinição: ${(e as Error).message}`);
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
      const u = await trx.updateTable('users').set({ passwordHash }).where('id', '=', row.userId).where('isActive', '=', true).returning(['id', 'role']).executeTakeFirst();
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
      await trx.updateTable('users').set({ passwordHash: await bcrypt.hash(dto.newPassword, 10) }).where('id', '=', user.userId).execute();
    });
    return { ok: true };
  }

  private async issueToken(userId: string, tenantId: string, role: UserRole) {
    const accessToken = await this.jwt.signAsync({ sub: userId, tid: tenantId, role });
    return { accessToken, tenantId, role };
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
