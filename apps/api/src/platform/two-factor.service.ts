import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { sql, type Transaction } from 'kysely';
import { seal, unseal } from '../common/secret-box';
import { base32, matchCode, newRecoveryCodes, newSecret, otpUrl, recoveryHash } from '../common/totp';
import { DatabaseService } from '../db/database.service';
import type { DB } from '../db/types';

const CHALLENGE_SCOPE = 'platform-2fa';
const context = (adminId: string) => `platform-2fa:${adminId}`;

/** Verificação em duas etapas do super admin: senha e, depois, o código do aplicativo autenticador. */
@Injectable()
export class TwoFactorService {
  private readonly logger = new Logger('TwoFactor');

  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
  ) {}

  async state(adminId: string) {
    const r = await this.database.db.selectFrom('platformAdminOtp').select(['enabledAt', 'recoveryCodes']).where('adminId', '=', adminId).where('enabledAt', 'is not', null).executeTakeFirst();
    return { enabled: !!r, since: r?.enabledAt ?? null, recoveryLeft: r?.recoveryCodes.length ?? 0 };
  }

  /** mfa amarra a sessão a este vínculo: sessão só com senha, ou de um celular já trocado, deixa de valer (PlatformAuthGuard). */
  async session(adminId: string) {
    const { since } = await this.state(adminId);
    return this.jwt.signAsync({ sub: adminId, scope: 'platform', ...(since ? { mfa: since.getTime() } : {}) }, { expiresIn: '12h' });
  }

  /** Entre a senha certa e o código: passe de 5 minutos, que não abre nenhuma tela. */
  challenge(adminId: string) {
    return this.jwt.signAsync({ sub: adminId, scope: CHALLENGE_SCOPE }, { expiresIn: '5m' });
  }

  async passChallenge(token: string, code: string): Promise<string> {
    let adminId: string;
    try {
      const p = await this.jwt.verifyAsync<{ sub: string; scope?: string }>(token);
      if (p.scope !== CHALLENGE_SCOPE) throw new Error('escopo');
      adminId = p.sub;
    } catch {
      throw new UnauthorizedException('O tempo para digitar o código acabou. Entre de novo.');
    }
    const admin = await this.database.db.selectFrom('platformAdmins').select('id').where('id', '=', adminId).where('isActive', '=', true).executeTakeFirst();
    // desvinculou neste meio-tempo: começa de novo, só com a senha
    if (!admin || !(await this.state(adminId)).enabled) throw new UnauthorizedException('Entre de novo.');
    await this.check(adminId, code);
    return adminId;
  }

  /** Pede a senha de novo: quem achou a sessão aberta não vincula o próprio celular. */
  async start(adminId: string, password: string) {
    const admin = await this.database.db.selectFrom('platformAdmins').select(['email', 'passwordHash']).where('id', '=', adminId).executeTakeFirstOrThrow();
    if (!(await bcrypt.compare(password, admin.passwordHash))) throw new BadRequestException('Senha incorreta');
    const secret = newSecret();
    const sealed = seal(secret.toString('base64'), context(adminId));
    const saved = await this.database.db
      .insertInto('platformAdminOtp')
      .values({ adminId, secret: sealed })
      .onConflict((oc) => oc.column('adminId').doUpdateSet({ secret: sealed, failures: 0, lockedUntil: null, lastStep: 0 }).where('platformAdminOtp.enabledAt', 'is', null))
      .returning('adminId')
      .executeTakeFirst();
    if (!saved) throw new ConflictException('O aplicativo já está vinculado. Desvincule antes de trocar de celular.');
    return { url: otpUrl(secret, process.env.PLATFORM_NAME?.trim() || 'Oxe Delivery', admin.email), key: base32(secret) };
  }

  /** O primeiro código prova que o celular leu o QR. As outras sessões caem; esta recebe uma nova. */
  async enable(adminId: string, code: string) {
    const codes = await this.check(adminId, code, true, (trx) => this.renew(trx, adminId, true));
    this.logger.log(`super admin ${adminId}: verificação em duas etapas ligada`);
    return { codes, accessToken: await this.session(adminId) };
  }

  async newCodes(adminId: string, code: string) {
    return { codes: await this.check(adminId, code, false, (trx) => this.renew(trx, adminId, false)) };
  }

  async disable(adminId: string, code: string) {
    await this.check(adminId, code, false, (trx) => trx.deleteFrom('platformAdminOtp').where('adminId', '=', adminId).execute());
    this.logger.warn(`super admin ${adminId}: verificação em duas etapas desligada`);
  }

  private async renew(trx: Transaction<DB>, adminId: string, enabling: boolean) {
    const codes = newRecoveryCodes();
    await trx
      .updateTable('platformAdminOtp')
      .set({ recoveryCodes: codes.map(recoveryHash), ...(enabling ? { enabledAt: new Date() } : {}) })
      .where('adminId', '=', adminId)
      .execute();
    return codes;
  }

  /**
   * Confere o código do aplicativo ou um de recuperação e, se estiver certo, faz `then` na mesma transação.
   * A linha fica presa: tentativas ao mesmo tempo não furam o limite nem usam o mesmo código duas vezes.
   * A cada 5 erros seguidos, espera de 15 min, dobrando até 24 h (o código de recuperação passa mesmo na espera).
   */
  private async check<T = void>(adminId: string, typed: string, enabling = false, then?: (trx: Transaction<DB>) => Promise<T>): Promise<T> {
    const r = await this.database.db.transaction().execute(async (trx): Promise<{ ok: true; value: T } | { ok: false; minutes: number }> => {
      const row = await trx
        .selectFrom('platformAdminOtp')
        .select(['secret', 'lastStep', 'recoveryCodes', 'failures'])
        .select(sql<number>`GREATEST(0, CEIL(EXTRACT(EPOCH FROM locked_until - now()) / 60))::int`.as('wait'))
        .where('adminId', '=', adminId)
        .where('enabledAt', enabling ? 'is' : 'is not', null)
        .forUpdate()
        .executeTakeFirst();
      if (!row) return { ok: false, minutes: 0 };
      const update = (set: Record<string, unknown>) => trx.updateTable('platformAdminOtp').set(set).where('adminId', '=', adminId).execute();
      const pass = async (set: Record<string, unknown>) => {
        await update({ ...set, failures: 0, lockedUntil: null });
        return { ok: true as const, value: (await then?.(trx)) as T };
      };

      const digits = typed.replace(/\s/g, '');
      if (/^\d{6}$/.test(digits)) {
        if (row.wait > 0) return { ok: false, minutes: row.wait };
        const secret = unseal(row.secret, context(adminId));
        if (!secret) this.logger.error('O segredo da verificação em duas etapas não abre: SECRETS_KEY ou JWT_SECRET mudou? Só os códigos de recuperação entram.');
        const step = secret && matchCode(Buffer.from(secret, 'base64'), digits, Number(row.lastStep));
        if (step) return pass({ lastStep: step });
      } else if (!enabling && row.recoveryCodes.includes(recoveryHash(typed))) {
        return pass({ recoveryCodes: row.recoveryCodes.filter((c) => c !== recoveryHash(typed)) });
      }
      const failures = row.failures + 1;
      const minutes = failures % 5 === 0 ? Math.min(24 * 60, 15 * 2 ** Math.min(10, failures / 5 - 1)) : 0;
      await update({ failures, ...(minutes ? { lockedUntil: sql`now() + make_interval(mins => ${minutes}::int)` } : {}) });
      this.logger.warn(`super admin ${adminId}: código de verificação errado (${failures})`);
      return { ok: false, minutes: row.wait || minutes };
    });
    if (r.ok) return r.value;
    if (r.minutes) throw new HttpException(`Muitos códigos errados. Tente de novo em ${r.minutes} min.`, HttpStatus.TOO_MANY_REQUESTS);
    throw new BadRequestException('Código incorreto. Confira o aplicativo e tente de novo.');
  }
}
