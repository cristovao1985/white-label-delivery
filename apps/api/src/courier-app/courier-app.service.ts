import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomInt } from 'node:crypto';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { normalizePhone, phoneVariants } from '../common/phone';
import { DatabaseService } from '../db/database.service';
import { DeliveriesService } from '../deliveries/deliveries.service';

/** Letras e números sem os que confundem (0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const randomCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** Código digitado: maiúsculas, sem espaço/traço. */
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

export const COURIER_TOKEN_SCOPE = 'courier_app';
const TOKEN_TTL = '120d';
const PIN_RESET_MINUTES = 30;
/** desde quando somar o "a receber" (todo o histórico) */
const SINCE = '2020-01-01';

const INACTIVE_MSG = 'Este entregador está desativado. Ative o cadastro dele em Entregadores antes de liberar o app.';

type LinkStatus = 'pending' | 'active' | 'revoked' | 'rejected';

export const VEHICLES = ['motorcycle', 'car', 'bicycle', 'on_foot'] as const;
export type Vehicle = (typeof VEHICLES)[number];
export type VehicleInput = { vehicle: Vehicle; vehiclePlate?: string | null; vehicleModel?: string | null; vehicleColor?: string | null };
const VEHICLE_COLUMNS = ['vehicle', 'vehiclePlate', 'vehicleModel', 'vehicleColor', 'vehicleUpdatedAt'] as const;
type VehicleRow = { vehicle: Vehicle | null; vehiclePlate: string | null; vehicleModel: string | null; vehicleColor: string | null; vehicleUpdatedAt: Date | null };
const vehicleOut = (r: VehicleRow) =>
  r.vehicle ? { type: r.vehicle, plate: r.vehiclePlate, model: r.vehicleModel, color: r.vehicleColor, updatedAt: r.vehicleUpdatedAt } : null;

/** Confere e normaliza o veículo: placa em maiúsculas sem traço (antiga ou Mercosul), obrigatória para moto e carro. */
function vehicleOrFail(v: VehicleInput) {
  if (!VEHICLES.includes(v.vehicle)) throw new BadRequestException('Escolha o veículo');
  const motor = v.vehicle === 'motorcycle' || v.vehicle === 'car';
  const plate = motor ? String(v.vehiclePlate ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
  if (motor && !/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(plate)) throw new BadRequestException('Placa inválida. Ex.: ABC1D23 ou ABC1234');
  const text = (x: string | null | undefined, max: number) => (x ?? '').trim().slice(0, max) || null;
  return {
    vehicle: v.vehicle,
    vehiclePlate: plate || null,
    vehicleModel: v.vehicle === 'on_foot' ? null : text(v.vehicleModel, 40),
    vehicleColor: v.vehicle === 'on_foot' ? null : text(v.vehicleColor, 20),
  };
}

/** Hoje (AAAA-MM-DD) no fuso de Brasília: fim do período do saldo. */
const today = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

@Injectable()
export class CourierAppService {
  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
    private readonly deliveries: DeliveriesService,
  ) {}

  private db() {
    return this.database.db;
  }

  private issue(accountId: string) {
    return this.jwt.signAsync({ scope: COURIER_TOKEN_SCOPE, sub: accountId }, { expiresIn: TOKEN_TTL }).then((accessToken) => ({ accessToken }));
  }

  /** Conta do token do app (Bearer). */
  async accountFromToken(header: string | undefined) {
    const [type, token] = String(header ?? '').split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();
    let sub: string;
    try {
      const p = await this.jwt.verifyAsync<{ scope?: string; sub: string }>(token);
      if (p.scope !== COURIER_TOKEN_SCOPE) throw new Error('escopo');
      sub = p.sub;
    } catch {
      throw new UnauthorizedException('Entre de novo no app');
    }
    const acc = await this.db().selectFrom('courierAccounts').select(['id', 'name', 'phone']).where('id', '=', sub).executeTakeFirst();
    if (!acc) throw new UnauthorizedException('Entre de novo no app');
    return acc;
  }

  private phoneOrFail(raw: string) {
    const phone = normalizePhone(raw);
    if (!phone) throw new BadRequestException('WhatsApp inválido. Use DDD + número.');
    return phone;
  }

  private pinOrFail(pin: string) {
    if (!/^\d{6}$/.test(pin)) throw new BadRequestException('O PIN tem 6 números');
    if (/^(\d)\1{5}$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) {
      throw new BadRequestException('Escolha um PIN mais difícil (sem repetir ou seguir a sequência)');
    }
    return pin;
  }

  private async tenantByCode(code: string) {
    const t = await this.db()
      .selectFrom('tenants')
      .select(['id', 'name'])
      .where('courierCode', '=', cleanCode(code))
      .where('isActive', '=', true)
      .executeTakeFirst();
    if (!t) throw new NotFoundException('Código não encontrado. Confira as letras com a loja.');
    return t;
  }

  // ------------------------------------------------------------------ app: conta

  /** Primeiro acesso: cria a conta já pedindo para entrar na loja do código. */
  async signup(dto: { phone: string; name: string; pin: string; code: string } & VehicleInput) {
    const phone = this.phoneOrFail(dto.phone);
    const pin = this.pinOrFail(dto.pin);
    const vehicle = vehicleOrFail(dto);
    const name = dto.name.trim();
    const tenant = await this.tenantByCode(dto.code);
    const exists = await this.db().selectFrom('courierAccounts').select('id').where('phone', 'in', phoneVariants(phone)).executeTakeFirst();
    if (exists) throw new ConflictException('Este WhatsApp já tem conta. Entre com seu PIN.');
    const acc = await this.db()
      .insertInto('courierAccounts')
      .values({ phone, name, pinHash: await bcrypt.hash(pin, 10), ...vehicle, vehicleUpdatedAt: new Date() })
      .returning('id')
      .executeTakeFirstOrThrow();
    await this.requestLink(acc.id, tenant.id);
    return this.issue(acc.id);
  }

  async login(dto: { phone: string; pin: string }) {
    const phone = this.phoneOrFail(dto.phone);
    const acc = await this.db().selectFrom('courierAccounts').select(['id', 'pinHash']).where('phone', 'in', phoneVariants(phone)).executeTakeFirst();
    if (!acc || !(await bcrypt.compare(dto.pin, acc.pinHash))) throw new UnauthorizedException('WhatsApp ou PIN incorretos');
    await this.db().updateTable('courierAccounts').set({ lastLoginAt: new Date() }).where('id', '=', acc.id).execute();
    return this.issue(acc.id);
  }

  /** Esqueceu o PIN: código de uso único que a loja gerou + PIN novo. */
  async resetPin(dto: { phone: string; resetCode: string; pin: string }) {
    const phone = this.phoneOrFail(dto.phone);
    const pin = this.pinOrFail(dto.pin);
    const acc = await this.db()
      .selectFrom('courierAccounts')
      .select(['id', 'pinResetHash', 'pinResetExpiresAt'])
      .where('phone', 'in', phoneVariants(phone))
      .executeTakeFirst();
    const ok = acc?.pinResetHash && acc.pinResetExpiresAt && acc.pinResetExpiresAt > new Date() && acc.pinResetHash === sha(cleanCode(dto.resetCode));
    if (!acc || !ok) throw new UnauthorizedException('Código inválido ou vencido. Peça outro para a loja.');
    await this.db()
      .updateTable('courierAccounts')
      .set({ pinHash: await bcrypt.hash(pin, 10), pinResetHash: null, pinResetExpiresAt: null, lastLoginAt: new Date() })
      .where('id', '=', acc.id)
      .execute();
    return this.issue(acc.id);
  }

  // ------------------------------------------------------------------ app: lojas

  /** Pede para entrar em mais uma loja (fica aguardando a aprovação dela). */
  async addStore(accountId: string, code: string) {
    const tenant = await this.tenantByCode(code);
    const status = await this.requestLink(accountId, tenant.id);
    return { tenantId: tenant.id, name: tenant.name, status };
  }

  private async requestLink(accountId: string, tenantId: string): Promise<LinkStatus> {
    const cur = await this.db().selectFrom('courierLinks').select(['id', 'status']).where('accountId', '=', accountId).where('tenantId', '=', tenantId).executeTakeFirst();
    if (!cur) {
      await this.db().insertInto('courierLinks').values({ accountId, tenantId, status: 'pending' }).execute();
      return 'pending';
    }
    // recusado antes: pode pedir de novo; ativo, pendente ou encerrado: fica como está (encerrado só a loja reabre)
    if (cur.status === 'rejected') {
      await this.db().updateTable('courierLinks').set({ status: 'pending', createdAt: new Date(), decidedAt: null, decidedBy: null }).where('id', '=', cur.id).execute();
      return 'pending';
    }
    return cur.status as LinkStatus;
  }

  /** Tela inicial: lojas e quanto falta receber de cada uma. */
  async me(accountId: string) {
    const acc = await this.db().selectFrom('courierAccounts').select(['name', 'phone', ...VEHICLE_COLUMNS]).where('id', '=', accountId).executeTakeFirstOrThrow();
    const links = await this.db()
      .selectFrom('courierLinks as l')
      .innerJoin('tenants as t', 't.id', 'l.tenantId')
      .leftJoin('tenantBranding as b', 'b.tenantId', 't.id')
      .select(['l.tenantId', 'l.courierId', 'l.status', 'l.createdAt', 't.name', 'b.displayName', 'b.logoUrl', 'b.primaryColor'])
      .where('l.accountId', '=', accountId)
      .where('l.status', '!=', 'rejected')
      .orderBy('l.createdAt')
      .execute();
    const stores = await Promise.all(
      links.map(async (l) => {
        let pendingCents = 0;
        let pendingDeliveries = 0;
        if (l.courierId && (l.status === 'active' || l.status === 'revoked')) {
          const r = await this.deliveries.report({ tenantId: l.tenantId, userId: '' }, { from: SINCE, to: today() }, l.courierId);
          const mine = r.couriers.find((c) => c.courierId === l.courierId);
          pendingCents = mine?.pending.totalCents ?? 0;
          pendingDeliveries = mine?.pending.deliveries ?? 0;
        }
        return {
          tenantId: l.tenantId,
          name: l.displayName || l.name,
          logoUrl: l.logoUrl,
          color: l.primaryColor,
          status: l.status as LinkStatus,
          pendingCents,
          pendingDeliveries,
        };
      }),
    );
    return { account: { name: acc.name, phone: acc.phone, vehicle: vehicleOut(acc) }, stores, totalPendingCents: stores.reduce((n, s) => n + s.pendingCents, 0) };
  }

  /** O entregador troca o veículo: vale para todas as lojas em que tem acesso (copia tipo e placa para o cadastro de cada uma). */
  async setVehicle(accountId: string, dto: VehicleInput) {
    const v = vehicleOrFail(dto);
    await this.db().updateTable('courierAccounts').set({ ...v, vehicleUpdatedAt: new Date() }).where('id', '=', accountId).execute();
    const links = await this.db()
      .selectFrom('courierLinks')
      .select(['tenantId', 'courierId'])
      .where('accountId', '=', accountId)
      .where('status', '=', 'active')
      .execute();
    for (const l of links) if (l.courierId) await this.copyVehicle(l.tenantId, l.courierId, v);
    return { ok: true };
  }

  /** Tipo e placa no cadastro do entregador na loja (modelo e cor ficam na conta dele). */
  private async copyVehicle(tenantId: string, courierId: string, v: { vehicle: Vehicle; vehiclePlate: string | null }) {
    await this.database.withTenant({ tenantId }, (trx) =>
      trx.updateTable('couriers').set({ vehicle: v.vehicle, vehiclePlate: v.vehiclePlate }).where('id', '=', courierId).execute(),
    );
  }

  /** Extrato de uma loja no período: entregas (sem dados do cliente) e pagamentos. Mesma conta do acerto da loja. */
  async statement(accountId: string, tenantId: string, from: string, to: string) {
    const link = await this.db()
      .selectFrom('courierLinks')
      .select(['courierId', 'status'])
      .where('accountId', '=', accountId)
      .where('tenantId', '=', tenantId)
      .executeTakeFirst();
    if (!link?.courierId || (link.status !== 'active' && link.status !== 'revoked')) throw new ForbiddenException('A loja ainda não liberou seu acesso');
    const r = await this.deliveries.report({ tenantId, userId: '' }, { from, to }, link.courierId);
    const mine = r.couriers.find((c) => c.courierId === link.courierId);
    const all = await this.deliveries.report({ tenantId, userId: '' }, { from: SINCE, to: today() }, link.courierId);
    const allMine = all.couriers.find((c) => c.courierId === link.courierId);
    return {
      status: link.status,
      from,
      to,
      payType: mine?.payType ?? null,
      payValue: mine?.payValue ?? null,
      /** a receber em todo o histórico (o número que precisa bater com a loja) */
      pendingAllCents: allMine?.pending.totalCents ?? 0,
      period: mine
        ? { deliveries: mine.deliveries, pending: mine.pending, paidDeliveries: mine.paid.deliveries }
        : { deliveries: 0, pending: { deliveries: 0, feesCents: 0, days: [], dailyCents: 0, totalCents: 0 }, paidDeliveries: 0 },
      // sem nome, endereço completo ou telefone do cliente: só o bairro
      lines: (mine?.lines ?? []).map((l) => ({
        orderId: l.orderId,
        number: l.number,
        storeName: l.storeName,
        neighborhood: (l.deliveryAddress as { neighborhood?: string } | null)?.neighborhood ?? null,
        day: l.day,
        deliveredAt: l.deliveredAt,
        feeCents: l.courierFeeCents,
        paid: l.paid,
      })),
      payments: r.payments.map((p) => ({
        id: p.id,
        periodStart: p.periodStart,
        periodEnd: p.periodEnd,
        deliveries: p.deliveries,
        deliveryFeesCents: p.deliveryFeesCents,
        dailyCents: p.dailyCents,
        adjustmentCents: p.adjustmentCents,
        tabDiscountCents: p.tabDiscountCents,
        totalCents: p.totalCents,
        notes: p.notes,
        paidAt: p.paidAt,
      })),
    };
  }

  // ------------------------------------------------------------------ painel da loja

  /** Código do negócio (cria na primeira vez), pedidos aguardando e situação de cada cadastro. */
  async storeOverview(user: AuthUser) {
    const code = (await this.db().selectFrom('tenants').select('courierCode').where('id', '=', user.tenantId).executeTakeFirst())?.courierCode ?? (await this.rotateCode(user)).code;
    const links = await this.db()
      .selectFrom('courierLinks as l')
      .innerJoin('courierAccounts as a', 'a.id', 'l.accountId')
      .select(['l.id', 'l.courierId', 'l.status', 'l.createdAt', 'a.name', 'a.phone', 'a.vehicle', 'a.vehiclePlate', 'a.vehicleModel', 'a.vehicleColor', 'a.vehicleUpdatedAt'])
      .where('l.tenantId', '=', user.tenantId)
      .where('l.status', 'in', ['pending', 'active', 'revoked'])
      .orderBy('l.createdAt')
      .execute();
    // sugere o cadastro com o mesmo WhatsApp
    const couriers = await this.database.withTenant(user, (trx) => trx.selectFrom('couriers').select(['id', 'name', 'phone']).execute());
    const linked = new Set(links.map((l) => l.courierId).filter(Boolean));
    const match = (phone: string) => {
      const variants = new Set(phoneVariants(phone));
      return couriers.find((c) => !linked.has(c.id) && variants.has(normalizePhone(c.phone) ?? ''))?.id ?? null;
    };
    return {
      code,
      requests: links
        .filter((l) => l.status === 'pending')
        .map((l) => ({ id: l.id, name: l.name, phone: l.phone, createdAt: l.createdAt, suggestedCourierId: match(l.phone), vehicle: vehicleOut(l) })),
      access: links
        .filter((l) => l.status !== 'pending')
        .map((l) => ({ linkId: l.id, courierId: l.courierId, status: l.status, accountName: l.name, vehicle: vehicleOut(l) })),
    };
  }

  /** Gera um código novo (o antigo deixa de servir para novos pedidos; quem já entrou continua). */
  async rotateCode(user: AuthUser) {
    for (let i = 0; i < 10; i++) {
      const code = randomCode();
      try {
        await this.db().updateTable('tenants').set({ courierCode: code }).where('id', '=', user.tenantId).execute();
        return { code };
      } catch (e) {
        if ((e as { code?: string }).code !== '23505') throw e; // repetido (raro): tenta outro
      }
    }
    throw new BadRequestException('Não foi possível gerar o código. Tente de novo.');
  }

  private async linkOfTenant(user: AuthUser, linkId: string) {
    const l = await this.db().selectFrom('courierLinks').select(['id', 'status', 'courierId', 'accountId']).where('id', '=', linkId).where('tenantId', '=', user.tenantId).executeTakeFirst();
    if (!l) throw new NotFoundException('Pedido de acesso não encontrado');
    return l;
  }

  /** Aprova o entregador, ligando a conta dele a um cadastro em Entregadores. */
  async approve(user: AuthUser, linkId: string, courierId: string) {
    const link = await this.linkOfTenant(user, linkId);
    if (link.status !== 'pending') throw new BadRequestException('Este pedido já foi respondido');
    const courier = await this.database.withTenant(user, (trx) => trx.selectFrom('couriers').select(['id', 'isActive']).where('id', '=', courierId).executeTakeFirst());
    if (!courier) throw new NotFoundException('Entregador não encontrado');
    if (!courier.isActive) throw new BadRequestException(INACTIVE_MSG);
    const taken = await this.db().selectFrom('courierLinks').select('id').where('courierId', '=', courierId).where('id', '!=', linkId).executeTakeFirst();
    if (taken) throw new ConflictException('Este cadastro já está ligado à conta de outro entregador');
    await this.db()
      .updateTable('courierLinks')
      .set({ status: 'active', courierId, decidedAt: new Date(), decidedBy: user.userId || null })
      .where('id', '=', linkId)
      .execute();
    // o veículo que ele informou no app vai para o cadastro da loja
    const acc = await this.db().selectFrom('courierAccounts').select(['vehicle', 'vehiclePlate']).where('id', '=', link.accountId).executeTakeFirst();
    if (acc?.vehicle) await this.copyVehicle(user.tenantId, courierId, { vehicle: acc.vehicle, vehiclePlate: acc.vehiclePlate });
    return { ok: true };
  }

  async reject(user: AuthUser, linkId: string) {
    const link = await this.linkOfTenant(user, linkId);
    if (link.status !== 'pending') throw new BadRequestException('Este pedido já foi respondido');
    await this.db().updateTable('courierLinks').set({ status: 'rejected', decidedAt: new Date(), decidedBy: user.userId || null }).where('id', '=', linkId).execute();
    return { ok: true };
  }

  /** Encerra (ou reabre) o acesso. Encerrado: o entregador ainda vê o histórico e o saldo a receber. */
  async setAccess(user: AuthUser, linkId: string, active: boolean) {
    const link = await this.linkOfTenant(user, linkId);
    if (link.status !== 'active' && link.status !== 'revoked') throw new BadRequestException('Este entregador não está no app');
    if (active && link.courierId) {
      const c = await this.database.withTenant(user, (trx) => trx.selectFrom('couriers').select('isActive').where('id', '=', link.courierId!).executeTakeFirst());
      if (!c?.isActive) throw new BadRequestException(INACTIVE_MSG);
    }
    await this.db()
      .updateTable('courierLinks')
      .set({ status: active ? 'active' : 'revoked', decidedAt: new Date(), decidedBy: user.userId || null })
      .where('id', '=', linkId)
      .execute();
    return { ok: true };
  }

  /**
   * Código para o entregador criar um PIN novo. Só quando ele trabalha apenas para este negócio:
   * com outras lojas no app, a troca é pelo suporte (senão uma loja poderia ver o extrato das outras).
   */
  async pinReset(user: AuthUser, linkId: string) {
    const link = await this.linkOfTenant(user, linkId);
    if (link.status !== 'active') throw new BadRequestException('Só para entregador com acesso liberado');
    const others = await this.db()
      .selectFrom('courierLinks')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('accountId', '=', link.accountId)
      .where('tenantId', '!=', user.tenantId)
      .where('status', 'in', ['active', 'revoked'])
      .executeTakeFirstOrThrow();
    if (others.n > 0) throw new BadRequestException('Este entregador também usa o app com outras lojas. A troca do PIN é feita pelo suporte da plataforma.');
    const code = randomCode();
    await this.db()
      .updateTable('courierAccounts')
      .set({ pinResetHash: sha(code), pinResetExpiresAt: new Date(Date.now() + PIN_RESET_MINUTES * 60_000) })
      .where('id', '=', link.accountId)
      .execute();
    return { code, minutes: PIN_RESET_MINUTES };
  }
}
