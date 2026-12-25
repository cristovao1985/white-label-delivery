import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import { CreateResellerDto, PlatformSettingsDto, TenantBillingDto, UpdateResellerDto } from './platform.dto';

export const RESELLER_SCOPE = 'reseller';

/** Quem está agindo na área de clientes: o super admin (todos) ou um revendedor (só os dele). */
export type Actor = { adminId: string } | { resellerId: string };

export interface Terms {
  minPriceCents: number;
  commissionBps: number;
}

/**
 * A conta da mensalidade, num lugar só. Por loja ativa (no mínimo uma).
 * Cliente direto: tudo é da plataforma. Cliente de revenda: a plataforma fica com o mínimo e com a
 * comissão sobre o que o revendedor cobrar acima dele; o resto é do revendedor.
 */
export function billing(priceCents: number, activeStores: number, terms: Terms | null) {
  const stores = Math.max(1, activeStores);
  const extra = terms ? Math.max(0, priceCents - terms.minPriceCents) : 0;
  const platformEach = terms ? Math.min(priceCents, terms.minPriceCents + Math.round((extra * terms.commissionBps) / 10_000)) : priceCents;
  return {
    priceCents,
    stores,
    totalCents: priceCents * stores,
    platformCents: platformEach * stores,
    resellerCents: (priceCents - platformEach) * stores,
    belowMin: !!terms && priceCents < terms.minPriceCents,
  };
}
export type Billing = ReturnType<typeof billing>;

const brl = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Senha provisória legível: sem 0/O/1/l para não confundir ao ditar. */
export function temporaryPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(randomBytes(12), (b) => chars[b % chars.length]).join('');
}

const COLUMNS = ['id', 'name', 'email', 'phone', 'document', 'notes', 'minPriceCents', 'commissionBps', 'isActive', 'mustChangePassword', 'lastLoginAt', 'createdAt'] as const;

@Injectable()
export class ResellersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
  ) {}

  // ---------------------------------------------------------------- valores

  settings() {
    return this.database.db.selectFrom('platformSettings').select(['directPriceCents', 'resellerMinPriceCents', 'resellerCommissionBps']).executeTakeFirstOrThrow();
  }

  async setSettings(dto: PlatformSettingsDto) {
    await this.database.db
      .updateTable('platformSettings')
      .set({ directPriceCents: dto.directPriceCents, resellerMinPriceCents: dto.resellerMinPriceCents, resellerCommissionBps: dto.resellerCommissionBps, updatedAt: new Date() })
      .execute();
    return this.settings();
  }

  /** Mínimo e comissão de cada revendedor (o combinado com ele ou o padrão). */
  async termsById() {
    const [s, rows] = await Promise.all([this.settings(), this.database.db.selectFrom('resellers').select(['id', 'minPriceCents', 'commissionBps']).execute()]);
    return {
      settings: s,
      terms: new Map<string, Terms>(rows.map((r) => [r.id, { minPriceCents: r.minPriceCents ?? s.resellerMinPriceCents, commissionBps: r.commissionBps ?? s.resellerCommissionBps }])),
    };
  }

  private async termsOf(resellerId: string) {
    const t = (await this.termsById()).terms.get(resellerId);
    if (!t) throw new NotFoundException('Revendedor não encontrado');
    return t;
  }

  /** Valor por loja de um cliente de revenda: sem valor, o mínimo; abaixo dele, recusa. */
  async checkedPrice(resellerId: string, priceCents: number | null | undefined) {
    const { minPriceCents } = await this.termsOf(resellerId);
    const price = priceCents ?? minPriceCents;
    if (price < minPriceCents) throw new BadRequestException(`A mensalidade mínima é ${brl(minPriceCents)} por loja`);
    return price;
  }

  /** Mensalidade do cliente. Só o super admin passa o cliente de uma revenda para outra (ou para direto). */
  async setBilling(actor: Actor, tenantId: string, dto: TenantBillingDto) {
    const tenant = await this.database.db.selectFrom('tenants').select(['id', 'resellerId']).where('id', '=', tenantId).executeTakeFirst();
    if (!tenant) throw new NotFoundException('Cliente não encontrado');
    if ('resellerId' in actor && dto.resellerId !== undefined) throw new ForbiddenException('Só a plataforma muda o cliente de revenda');
    const resellerId = 'resellerId' in actor ? actor.resellerId : dto.resellerId === undefined ? tenant.resellerId : dto.resellerId;
    const monthlyPriceCents = resellerId ? await this.checkedPrice(resellerId, dto.monthlyPriceCents) : (dto.monthlyPriceCents ?? null);
    await this.database.db.updateTable('tenants').set({ resellerId, monthlyPriceCents }).where('id', '=', tenantId).execute();
    return { resellerId, monthlyPriceCents };
  }

  // ----------------------------------------------------------- super admin

  list() {
    return this.database.db.selectFrom('resellers').select(COLUMNS).orderBy('name').execute();
  }

  async create(dto: CreateResellerDto) {
    await this.emailFree(dto.email);
    const password = temporaryPassword();
    const row = await this.database.db
      .insertInto('resellers')
      .values({
        name: dto.name,
        email: dto.email.toLowerCase(),
        phone: dto.phone ?? null,
        document: dto.document ?? null,
        notes: dto.notes ?? null,
        minPriceCents: dto.minPriceCents ?? null,
        commissionBps: dto.commissionBps ?? null,
        passwordHash: await bcrypt.hash(password, 10),
      })
      .returning(COLUMNS)
      .executeTakeFirstOrThrow();
    return { ...row, temporaryPassword: password };
  }

  /** Desativar tira só o acesso do revendedor: os clientes dele continuam funcionando. */
  async update(id: string, dto: UpdateResellerDto) {
    if (dto.email) await this.emailFree(dto.email, id);
    const row = await this.database.db
      .updateTable('resellers')
      .set({ ...dto, ...(dto.email ? { email: dto.email.toLowerCase() } : {}), updatedAt: new Date() })
      .where('id', '=', id)
      .returning(COLUMNS)
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Revendedor não encontrado');
    return row;
  }

  async resetPassword(id: string) {
    const password = temporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    const row = await this.database.db
      .updateTable('resellers')
      .set((eb) => ({ passwordHash, mustChangePassword: true, sessionVersion: eb('sessionVersion', '+', 1) }))
      .where('id', '=', id)
      .returning(['name', 'email', 'phone'])
      .executeTakeFirst();
    if (!row) throw new NotFoundException('Revendedor não encontrado');
    return { ...row, temporaryPassword: password };
  }

  private async emailFree(email: string, exceptId?: string) {
    const taken = await this.database.db
      .selectFrom('resellers')
      .select('id')
      .where('email', '=', email)
      .$if(!!exceptId, (q) => q.where('id', '!=', exceptId!))
      .executeTakeFirst();
    if (taken) throw new ConflictException('Já existe um revendedor com este e-mail');
  }

  // ------------------------------------------------------------ revendedor

  async login(email: string, password: string) {
    const r = await this.database.db.selectFrom('resellers').select(['id', 'passwordHash', 'isActive']).where('email', '=', email.trim()).executeTakeFirst();
    if (!r?.isActive || !(await bcrypt.compare(password, r.passwordHash))) throw new UnauthorizedException('E-mail ou senha incorretos');
    await this.database.db.updateTable('resellers').set({ lastLoginAt: new Date() }).where('id', '=', r.id).execute();
    return this.session(r.id);
  }

  private async session(id: string) {
    const r = await this.database.db.selectFrom('resellers').select(['sessionVersion', 'mustChangePassword']).where('id', '=', id).executeTakeFirstOrThrow();
    return { accessToken: await this.jwt.signAsync({ sub: id, scope: RESELLER_SCOPE, ver: r.sessionVersion }, { expiresIn: '12h' }), mustChangePassword: r.mustChangePassword };
  }

  async changePassword(id: string, currentPassword: string, newPassword: string) {
    const r = await this.database.db.selectFrom('resellers').select('passwordHash').where('id', '=', id).executeTakeFirstOrThrow();
    if (!(await bcrypt.compare(currentPassword, r.passwordHash))) throw new BadRequestException('A senha atual está incorreta');
    if (currentPassword === newPassword) throw new BadRequestException('A nova senha precisa ser diferente da atual');
    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.database.db
      .updateTable('resellers')
      .set((eb) => ({ passwordHash, mustChangePassword: false, sessionVersion: eb('sessionVersion', '+', 1) }))
      .where('id', '=', id)
      .execute();
    return this.session(id);
  }

  async me(id: string) {
    const r = await this.database.db.selectFrom('resellers').select(['name', 'email', 'mustChangePassword']).where('id', '=', id).executeTakeFirstOrThrow();
    return { ...r, ...(await this.termsOf(id)) };
  }

  /** O cliente é deste revendedor? Senão, responde como se não existisse. */
  async own(resellerId: string, tenantId: string) {
    const t = await this.database.db.selectFrom('tenants').select('id').where('id', '=', tenantId).where('resellerId', '=', resellerId).executeTakeFirst();
    if (!t) throw new NotFoundException('Cliente não encontrado');
  }
}
