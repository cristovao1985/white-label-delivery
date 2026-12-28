import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import type { CreateWaiterDto, UpdateWaiterDto, WaiterPaymentDto } from './waiters.dto';

/** Acerto: no máximo um ano por vez. */
const MAX_DAYS = 366;
type PayMode = 'service_fee' | 'commission';

/** só DDD + número, sem o 55 */
const localPhone = (p: string | null | undefined) => (p ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
const pct = (v: string | number) => Number(v);
const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Garçons da loja: cadastro, acerto do período e pagamento.
 * Conta para o garçom o pedido concluído (não cancelado) com ele, pelo dia em que foi feito (fuso da loja).
 *   service_fee: recebe a taxa de serviço cobrada nesses pedidos
 *   commission:  recebe o % dele sobre as vendas (itens com desconto, sem taxa de entrega e de serviço)
 */
@Injectable()
export class WaitersService {
  constructor(private readonly database: DatabaseService) {}

  list(user: AuthUser, storeId: string, includeInactive: boolean) {
    return this.database.withTenant(user, async (trx) => {
      await this.store(trx, storeId);
      let q = trx.selectFrom('waiters').select(['id', 'name', 'phone', 'commissionPercent', 'isActive']).where('storeId', '=', storeId).orderBy('name');
      if (!includeInactive) q = q.where('isActive', '=', true);
      const rows = await q.execute();
      // o garçom entra com o WhatsApp dele: o mesmo número no cadastro diz qual garçom é
      const me = localPhone((await trx.selectFrom('users').select('phone').where('id', '=', user.userId).executeTakeFirst())?.phone);
      return rows.map((w) => ({ ...w, commissionPercent: pct(w.commissionPercent), isMe: !!me && localPhone(w.phone) === me }));
    });
  }

  create(user: AuthUser, storeId: string, dto: CreateWaiterDto) {
    return this.database.withTenant(user, async (trx) => {
      await this.store(trx, storeId);
      const w = await trx
        .insertInto('waiters')
        .values({
          tenantId: user.tenantId,
          storeId,
          name: dto.name.trim(),
          phone: dto.phone || null,
          ...(dto.commissionPercent !== undefined ? { commissionPercent: dto.commissionPercent } : {}),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return { id: w.id };
    });
  }

  update(user: AuthUser, storeId: string, id: string, dto: UpdateWaiterDto) {
    return this.database.withTenant(user, async (trx) => {
      const patch = Object.fromEntries(
        Object.entries({ ...dto, name: dto.name?.trim(), phone: dto.phone === undefined ? undefined : dto.phone || null }).filter(([, v]) => v !== undefined),
      );
      const r = Object.keys(patch).length
        ? await trx.updateTable('waiters').set(patch).where('id', '=', id).where('storeId', '=', storeId).returning('id').executeTakeFirst()
        : await trx.selectFrom('waiters').select('id').where('id', '=', id).where('storeId', '=', storeId).executeTakeFirst();
      if (!r) throw new NotFoundException('Garçom não encontrado');
      return { id: r.id };
    });
  }

  /** Acerto por garçom no período: pendente e já pago, com os pagamentos registrados. */
  report(user: AuthUser, storeId: string, from: string, to: string) {
    this.checkPeriod(from, to);
    return this.database.withTenant(user, async (trx) => {
      const store = await this.store(trx, storeId);
      const mode = store.waiterPayMode as PayMode;
      const [rows, waiters, payments] = await Promise.all([
        this.orders(trx, storeId, store.timezone, from, to)
          .select((eb) => [
            'o.waiterId',
            eb.fn.countAll<string>().as('orders'),
            sql<number>`coalesce(sum(greatest(o.subtotal_cents - o.discount_cents, 0)), 0)::int`.as('sales'),
            sql<number>`coalesce(sum(o.service_fee_cents), 0)::int`.as('fees'),
            sql<number>`count(*) FILTER (WHERE o.waiter_payment_id IS NULL)::int`.as('pendingOrders'),
            sql<number>`coalesce(sum(greatest(o.subtotal_cents - o.discount_cents, 0)) FILTER (WHERE o.waiter_payment_id IS NULL), 0)::int`.as('pendingSales'),
            sql<number>`coalesce(sum(o.service_fee_cents) FILTER (WHERE o.waiter_payment_id IS NULL), 0)::int`.as('pendingFees'),
          ])
          .groupBy('o.waiterId')
          .execute(),
        trx.selectFrom('waiters').select(['id', 'name', 'commissionPercent', 'isActive']).where('storeId', '=', storeId).execute(),
        trx
          .selectFrom('waiterPayments as p')
          .innerJoin('waiters as w', 'w.id', 'p.waiterId')
          .leftJoin('users as u', 'u.id', 'p.paidBy')
          .select([
            'p.id',
            'p.waiterId',
            'w.name as waiterName',
            sql<string>`to_char(p.period_start, 'YYYY-MM-DD')`.as('periodStart'),
            sql<string>`to_char(p.period_end, 'YYYY-MM-DD')`.as('periodEnd'),
            'p.payMode',
            'p.orders',
            'p.salesCents',
            'p.amountCents',
            'p.adjustmentCents',
            'p.totalCents',
            sql<boolean>`p.cash_movement_id IS NOT NULL`.as('fromCash'),
            'p.notes',
            'p.paidAt',
            'u.name as paidByName',
          ])
          .where('p.storeId', '=', storeId)
          .where(sql<boolean>`p.period_start <= ${to}::date AND p.period_end >= ${from}::date`)
          .orderBy('p.paidAt', 'desc')
          .execute(),
      ]);

      const byId = new Map(rows.map((r) => [r.waiterId, r]));
      const list = waiters
        .map((w) => {
          const r = byId.get(w.id);
          const percent = pct(w.commissionPercent);
          const pendingSales = r?.pendingSales ?? 0;
          return {
            waiterId: w.id,
            name: w.name,
            isActive: w.isActive,
            commissionPercent: percent,
            orders: Number(r?.orders ?? 0),
            salesCents: r?.sales ?? 0,
            serviceFeeCents: r?.fees ?? 0,
            pending: {
              orders: r?.pendingOrders ?? 0,
              salesCents: pendingSales,
              serviceFeeCents: r?.pendingFees ?? 0,
              amountCents: mode === 'service_fee' ? (r?.pendingFees ?? 0) : Math.round((pendingSales * percent) / 100),
            },
          };
        })
        // quem trabalhou no período ou ainda está ativo
        .filter((w) => w.orders > 0 || w.isActive)
        .sort((a, b) => b.pending.amountCents - a.pending.amountCents || b.orders - a.orders || a.name.localeCompare(b.name));

      return {
        from,
        to,
        payMode: mode,
        serviceFeePercent: store.serviceFeePercent == null ? null : pct(store.serviceFeePercent),
        waiters: list,
        totals: {
          orders: list.reduce((n, w) => n + w.orders, 0),
          salesCents: list.reduce((n, w) => n + w.salesCents, 0),
          serviceFeeCents: list.reduce((n, w) => n + w.serviceFeeCents, 0),
          pendingCents: list.reduce((n, w) => n + w.pending.amountCents, 0),
          paidCents: payments.reduce((n, p) => n + p.totalCents, 0),
        },
        payments,
      };
    });
  }

  /**
   * Paga o garçom: tudo que estiver pendente no período + ajuste. Os pedidos ficam marcados como pagos.
   * Com "pago com dinheiro do caixa", lança a sangria no caixa aberto da loja.
   */
  pay(user: AuthUser, storeId: string, waiterId: string, dto: WaiterPaymentDto) {
    const from = dto.from.slice(0, 10);
    const to = dto.to.slice(0, 10);
    this.checkPeriod(from, to);
    return this.database.withTenant(user, async (trx) => {
      const store = await this.store(trx, storeId);
      const mode = store.waiterPayMode as PayMode;
      const waiter = await trx
        .selectFrom('waiters')
        .select(['id', 'name', 'commissionPercent'])
        .where('id', '=', waiterId)
        .where('storeId', '=', storeId)
        .forUpdate()
        .executeTakeFirst();
      if (!waiter) throw new NotFoundException('Garçom não encontrado');

      const pending = await this.orders(trx, storeId, store.timezone, from, to)
        .select(['o.id', sql<number>`greatest(o.subtotal_cents - o.discount_cents, 0)::int`.as('sales'), 'o.serviceFeeCents'])
        .where('o.waiterId', '=', waiterId)
        .where('o.waiterPaymentId', 'is', null)
        .forUpdate()
        .execute();
      const salesCents = pending.reduce((n, o) => n + o.sales, 0);
      const amountCents = mode === 'service_fee' ? pending.reduce((n, o) => n + o.serviceFeeCents, 0) : Math.round((salesCents * pct(waiter.commissionPercent)) / 100);
      const adjustmentCents = dto.adjustmentCents ?? 0;
      const totalCents = amountCents + adjustmentCents;
      if (!pending.length && !adjustmentCents) throw new BadRequestException('Nada pendente para este garçom no período');
      if (totalCents < 0) throw new BadRequestException('O desconto é maior que o valor a pagar');

      // pago com o dinheiro da gaveta: precisa do caixa aberto
      let movementId: string | null = null;
      if (dto.fromCash && totalCents > 0) {
        const reg = await trx.selectFrom('cashRegisters').select('id').where('storeId', '=', storeId).where('closedAt', 'is', null).forUpdate().executeTakeFirst();
        if (!reg) throw new ForbiddenException('O caixa desta loja está fechado: abra o caixa ou desmarque "pago com dinheiro do caixa"');
        const m = await trx
          .insertInto('cashMovements')
          .values({
            tenantId: user.tenantId,
            storeId,
            registerId: reg.id,
            kind: 'withdrawal',
            category: 'waiter',
            amountCents: totalCents,
            waiterId,
            description: `Acerto ${from === to ? shortDate(from) : `${shortDate(from)} a ${shortDate(to)}`}`,
            createdBy: user.userId,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        movementId = m.id;
      }

      const p = await trx
        .insertInto('waiterPayments')
        .values({
          tenantId: user.tenantId,
          storeId,
          waiterId,
          periodStart: from,
          periodEnd: to,
          payMode: mode,
          orders: pending.length,
          salesCents,
          amountCents,
          adjustmentCents,
          totalCents,
          cashMovementId: movementId,
          notes: dto.notes?.trim() || null,
          paidBy: user.userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      if (pending.length) {
        await trx
          .updateTable('orders')
          .set({ waiterPaymentId: p.id })
          .where(
            'id',
            'in',
            pending.map((o) => o.id),
          )
          .execute();
      }
      return { id: p.id, totalCents, orders: pending.length, fromCash: !!movementId };
    });
  }

  // ------------------------------------------------------------------ internos

  private checkPeriod(from: string, to: string) {
    if (from > to) throw new BadRequestException('A data inicial é depois da final');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > MAX_DAYS) throw new BadRequestException('Escolha um período de até 1 ano');
  }

  private async store(trx: Trx, storeId: string) {
    const s = await trx.selectFrom('stores').select(['id', 'timezone', 'waiterPayMode', 'serviceFeePercent']).where('id', '=', storeId).executeTakeFirst();
    if (!s) throw new NotFoundException('Loja não encontrada');
    return s;
  }

  /** Pedidos concluídos com garçom, feitos no período (dias no fuso da loja). */
  private orders(trx: Trx, storeId: string, timezone: string, from: string, to: string) {
    return trx
      .selectFrom('orders as o')
      .where('o.storeId', '=', storeId)
      .where('o.waiterId', 'is not', null)
      .where('o.status', '=', 'completed')
      .where(sql<boolean>`(o.placed_at AT TIME ZONE ${timezone})::date BETWEEN ${from}::date AND ${to}::date`);
  }
}
