import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import type { CloseCashDto, CashMovementDto, OpenCashDto } from './cash.dto';

/** Consulta de caixas: no máximo um ano por vez. */
const MAX_DAYS = 366;

const isManager = (user: AuthUser) => user.role === 'owner' || user.role === 'manager';

type Line = { orders: number; totalCents: number };

export interface CashSummary {
  /** pedidos não cancelados feitos com o caixa aberto */
  orders: number;
  salesCents: number;
  /** por forma de pagamento (Dinheiro, Pix, Crédito, Pago no app…) */
  byPayment: (Line & { paymentMethod: string | null })[];
  /** por plataforma/origem (Balcão, iFood, 99Food, Quero, Catálogo…) */
  byChannel: (Line & { channel: string })[];
  /** ainda a receber (pedido marcado como não pago) */
  unpaid: Line;
  cancelled: Line;
  /** taxa de serviço cobrada nas mesas (dos garçons; já está dentro das vendas) */
  serviceFeeCents: number;
  /** composição do faturamento: itens (antes do desconto), entregas e descontos */
  itemsCents?: number;
  deliveryFeeCents?: number;
  /** taxas extras lançadas nos pedidos (ex.: taxa de outra plataforma) */
  extraFeeCents?: number;
  discountCents?: number;
  /** vendas em dinheiro ainda não pagas (com o entregador ou na mesa) */
  cashUnpaidCents?: number;
  /** fiado pago neste caixa (venda de qualquer dia), por forma; em dinheiro já está nos reforços */
  tabReceived?: { method: string; payments: number; totalCents: number }[];
  /** pedidos do dia feitos antes de abrir o caixa (já incluídos) */
  earlyOrders?: number;
  /** em andamento quando o resumo foi feito */
  inProgress: number;
  cashSalesCents: number;
  withdrawalsCents: number;
  depositsCents: number;
  openingCents: number;
  /** fundo + vendas em dinheiro + reforços − sangrias */
  expectedCashCents: number;
}

@Injectable()
export class CashService {
  constructor(private readonly database: DatabaseService) {}

  // ------------------------------------------------------------------ caixa atual

  /** Caixa aberto da loja. O atendente vê o caixa e os lançamentos; os totais, só gerente e dono. */
  current(user: AuthUser, storeId: string) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const reg = await this.registers(trx).where('r.storeId', '=', storeId).where('r.closedAt', 'is', null).executeTakeFirst();
      if (!reg) {
        // a loja já usou o caixa alguma vez? (o Novo pedido só avisa "caixa fechado" para quem usa)
        const used = await trx.selectFrom('cashRegisters').select('id').where('storeId', '=', storeId).limit(1).executeTakeFirst();
        return { register: null, usesCash: !!used };
      }
      const movements = await this.movements(trx, reg.id);
      const summary = isManager(user) ? await this.summarize(trx, storeId, reg.id, reg.openedAt, null, reg.openingCents) : undefined;
      return { register: reg, movements, summary };
    });
  }

  open(user: AuthUser, storeId: string, dto: OpenCashDto) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const already = await trx.selectFrom('cashRegisters').select('id').where('storeId', '=', storeId).where('closedAt', 'is', null).executeTakeFirst();
      if (already) throw new ConflictException('O caixa desta loja já está aberto');
      const reg = await trx
        .insertInto('cashRegisters')
        .values({
          tenantId: user.tenantId,
          storeId,
          openedBy: user.userId,
          openingCents: dto.openingCents,
          openingNotes: dto.notes?.trim() || null,
        })
        .returning('id')
        .executeTakeFirstOrThrow()
        .catch((e: { code?: string }) => {
          // duas pessoas abrindo ao mesmo tempo
          if (e.code === '23505') throw new ConflictException('O caixa desta loja já está aberto');
          throw e;
        });
      return { id: reg.id };
    });
  }

  addMovement(user: AuthUser, storeId: string, dto: CashMovementDto) {
    return this.database.withTenant(user, async (trx) => {
      const reg = await this.openRegister(trx, storeId);
      if (dto.courierId) {
        const courier = await trx.selectFrom('couriers').select('id').where('id', '=', dto.courierId).executeTakeFirst();
        if (!courier) throw new BadRequestException('Entregador não encontrado');
      }
      if (dto.waiterId) {
        const waiter = await trx.selectFrom('waiters').select('id').where('id', '=', dto.waiterId).where('storeId', '=', storeId).executeTakeFirst();
        if (!waiter) throw new BadRequestException('Garçom não encontrado');
      }
      if (dto.category === 'advance') throw new BadRequestException('Vale: lance em Clientes e fiado, na conta da pessoa');
      if (dto.kind === 'deposit' && !['change', 'other'].includes(dto.category)) throw new BadRequestException('Reforço: use troco ou outro');
      if (dto.kind === 'deposit' && dto.category === 'tab') throw new BadRequestException('Fiado recebido: lance em Clientes e fiado');
      if (dto.kind === 'withdrawal' && (dto.category === 'change' || dto.category === 'tab')) throw new BadRequestException('Sangria: escolha para que foi o dinheiro');
      const m = await trx
        .insertInto('cashMovements')
        .values({
          tenantId: user.tenantId,
          storeId,
          registerId: reg.id,
          kind: dto.kind,
          category: dto.category,
          amountCents: dto.amountCents,
          description: dto.description?.trim() || null,
          courierId: dto.category === 'courier' ? (dto.courierId ?? null) : null,
          waiterId: dto.category === 'waiter' ? (dto.waiterId ?? null) : null,
          createdBy: user.userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return { id: m.id };
    });
  }

  /** Apaga um lançamento lançado errado (só com o caixa aberto; gerente e dono). */
  removeMovement(user: AuthUser, storeId: string, movementId: string) {
    return this.database.withTenant(user, async (trx) => {
      const reg = await this.openRegister(trx, storeId);
      const tab = await trx.selectFrom('tabPayments').select('id').where('movementId', '=', movementId).executeTakeFirst();
      if (tab) throw new BadRequestException('Este reforço é um fiado recebido. Estorne em Clientes e fiado → Recebidos.');
      const advance = await trx.selectFrom('tabCharges').select('id').where('movementId', '=', movementId).executeTakeFirst();
      if (advance) throw new BadRequestException('Esta sangria é um vale na conta de uma pessoa. Apague o vale em Clientes e fiado.');
      const r = await trx.deleteFrom('cashMovements').where('id', '=', movementId).where('registerId', '=', reg.id).executeTakeFirst();
      if (!r.numDeletedRows) throw new NotFoundException('Lançamento não encontrado neste caixa');
      return { ok: true };
    });
  }

  /** Fecha o caixa: guarda o retrato dos totais e a diferença entre o contado e o esperado. */
  close(user: AuthUser, storeId: string, dto: CloseCashDto) {
    return this.database.withTenant(user, async (trx) => {
      const reg = await this.openRegister(trx, storeId, true);
      const closedAt = new Date();
      const summary = await this.summarize(trx, storeId, reg.id, reg.openedAt, closedAt, reg.openingCents);
      await trx
        .updateTable('cashRegisters')
        .set({
          closedAt,
          closedBy: user.userId,
          countedCashCents: dto.countedCashCents,
          expectedCashCents: summary.expectedCashCents,
          summary: JSON.stringify(summary),
          closingNotes: dto.notes?.trim() || null,
        })
        .where('id', '=', reg.id)
        .execute();
      return { id: reg.id, expectedCashCents: summary.expectedCashCents, differenceCents: dto.countedCashCents - summary.expectedCashCents };
    });
  }

  // ------------------------------------------------------------------ consulta

  /** Caixas abertos no período (dias no fuso da loja), com os totais de cada um e do período. */
  list(user: AuthUser, storeId: string, from: string, to: string) {
    if (from > to) throw new BadRequestException('A data inicial é depois da final');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 > MAX_DAYS) throw new BadRequestException('Escolha um período de até 1 ano');
    return this.database.withTenant(user, async (trx) => {
      const store = await this.assertStore(trx, storeId);
      const regs = await this.registers(trx)
        .where('r.storeId', '=', storeId)
        .where(sql<boolean>`(r.opened_at AT TIME ZONE ${store.timezone})::date BETWEEN ${from}::date AND ${to}::date`)
        .orderBy('r.openedAt', 'desc')
        .execute();
      const changed = await this.changedRegisters(trx, regs.map((r) => r.id));
      const list = await Promise.all(regs.map((r) => this.withSummary(trx, storeId, r, changed.has(r.id))));
      return { from, to, registers: list, totals: totalsOf(list.map((r) => r.summary)) };
    });
  }

  detail(user: AuthUser, storeId: string, registerId: string) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const r = await this.registers(trx).where('r.id', '=', registerId).where('r.storeId', '=', storeId).executeTakeFirst();
      if (!r) throw new NotFoundException('Caixa não encontrado');
      const changed = (await this.changedRegisters(trx, [r.id])).has(r.id);
      const { summary, differenceCents, atClosing, ...register } = await this.withSummary(trx, storeId, r, changed);
      const movements = await this.movements(trx, r.id);
      return { register, summary, movements, differenceCents, atClosing, changes: changed ? await this.changesAfterClosing(trx, storeId, r) : [] };
    });
  }

  // ------------------------------------------------------------------ internos

  /** Caixas fechados em que algum pedido mudou de valor, pagamento ou foi cancelado/reaberto depois do fechamento. */
  private async changedRegisters(trx: Trx, ids: string[]) {
    if (!ids.length) return new Set<string>();
    const { rows } = await sql<{ id: string }>`
      SELECT r.id FROM cash_registers r
       WHERE r.id = ANY(${ids}::uuid[]) AND r.closed_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM order_changes c JOIN orders o ON o.id = c.order_id
                      WHERE c.store_id = r.store_id AND c.created_at > r.closed_at AND c.after ?| ARRAY['totalCents', 'paymentMethod', 'paymentParts', 'status']
                        AND o.placed_at < r.closed_at AND o.placed_at >= r.opened_at - interval '1 day')`.execute(trx);
    return new Set(rows.map((r) => r.id));
  }

  /** Aberto: conta na hora. Fechado: vale o fechamento, recalculado se um pedido dele mudou depois (o original vai junto). */
  private async withSummary(trx: Trx, storeId: string, r: Awaited<ReturnType<ReturnType<CashService['registers']>['executeTakeFirstOrThrow']>>, changed: boolean) {
    const { summary: saved, ...rest } = r;
    const old = saved as CashSummary | null;
    const summary = old && !changed ? old : await this.summarize(trx, storeId, r.id, r.openedAt, r.closedAt, r.openingCents);
    // caixas fechados antes desta conta existir
    summary.tabReceived ??= await this.tabReceived(trx, r.id);
    const pay = (s: CashSummary) => JSON.stringify(s.byPayment.map((p) => [p.paymentMethod, p.orders, p.totalCents]).sort());
    const differs = !!old && old !== summary && (old.salesCents !== summary.salesCents || old.orders !== summary.orders || pay(old) !== pay(summary));
    const expectedCashCents = r.closedAt ? summary.expectedCashCents : null;
    return {
      ...rest,
      expectedCashCents,
      summary,
      differenceCents: r.countedCashCents != null && expectedCashCents != null ? r.countedCashCents - expectedCashCents : null,
      /** como estava quando fechou (só se foi recalculado) */
      atClosing: differs && old ? { orders: old.orders, salesCents: old.salesCents, expectedCashCents: old.expectedCashCents } : null,
    };
  }

  private tabReceived(trx: Trx, registerId: string) {
    return trx
      .selectFrom('tabPayments')
      .select(['method', sql<number>`count(*)::int`.as('payments'), sql<number>`sum(amount_cents)::int`.as('totalCents')])
      .where('registerId', '=', registerId)
      .groupBy('method')
      .orderBy(sql`sum(amount_cents)`, 'desc')
      .execute();
  }

  private changesAfterClosing(trx: Trx, storeId: string, r: { openedAt: Date; closedAt: Date | null }) {
    return trx
      .selectFrom('orderChanges as c')
      .innerJoin('orders as o', 'o.id', 'c.orderId')
      .leftJoin('users as u', 'u.id', 'c.changedBy')
      .select(['c.id', 'o.id as orderId', 'o.number', 'c.reason', 'c.before', 'c.after', 'c.createdAt', 'u.name as changedByName'])
      .where('c.storeId', '=', storeId)
      .where('c.createdAt', '>', r.closedAt!)
      .where('o.placedAt', '<', r.closedAt!)
      .where('o.placedAt', '>=', new Date(r.openedAt.getTime() - 86_400_000))
      .where(sql<boolean>`c.after ?| ARRAY['totalCents', 'paymentMethod', 'paymentParts', 'status']`)
      .orderBy('c.id', 'desc')
      .limit(100)
      .execute();
  }

  private async assertStore(trx: Trx, storeId: string) {
    const store = await trx.selectFrom('stores').select(['id', 'timezone']).where('id', '=', storeId).executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');
    return store;
  }

  private async openRegister(trx: Trx, storeId: string, lock = false) {
    await this.assertStore(trx, storeId);
    let q = trx.selectFrom('cashRegisters').select(['id', 'openedAt', 'openingCents']).where('storeId', '=', storeId).where('closedAt', 'is', null);
    if (lock) q = q.forUpdate();
    const reg = await q.executeTakeFirst();
    if (!reg) throw new ForbiddenException('O caixa desta loja está fechado: abra o caixa primeiro');
    return reg;
  }

  private registers(trx: Trx) {
    return trx
      .selectFrom('cashRegisters as r')
      .leftJoin('users as uo', 'uo.id', 'r.openedBy')
      .leftJoin('users as uc', 'uc.id', 'r.closedBy')
      .select([
        'r.id',
        'r.openedAt',
        'r.openingCents',
        'r.openingNotes',
        'r.closedAt',
        'r.countedCashCents',
        'r.expectedCashCents',
        'r.closingNotes',
        'r.summary',
        'uo.name as openedByName',
        'uc.name as closedByName',
      ]);
  }

  private movements(trx: Trx, registerId: string) {
    return trx
      .selectFrom('cashMovements as m')
      .leftJoin('users as u', 'u.id', 'm.createdBy')
      .leftJoin('couriers as c', 'c.id', 'm.courierId')
      .leftJoin('waiters as w', 'w.id', 'm.waiterId')
      .select(['m.id', 'm.kind', 'm.category', 'm.amountCents', 'm.description', 'm.createdAt', 'u.name as createdByName', 'c.name as courierName', 'w.name as waiterName'])
      .where('m.registerId', '=', registerId)
      .orderBy('m.createdAt', 'desc')
      .execute();
  }

  /**
   * Totais dos pedidos do caixa e dos lançamentos dele.
   * Entram os pedidos feitos com o caixa aberto e também os do mesmo dia feitos com o caixa fechado
   * (ex.: pedido do app antes de abrir): desde o início do dia (5h, fuso da loja) ou desde o
   * fechamento do caixa anterior, o que for mais tarde. Assim nenhum pedido fica fora de um caixa.
   */
  private async summarize(trx: Trx, storeId: string, registerId: string, openedAt: Date, closedAt: Date | null, openingCents: number): Promise<CashSummary> {
    const { rows } = await sql<{ start: Date }>`
      SELECT greatest(
        (date_trunc('day', (${openedAt}::timestamptz AT TIME ZONE s.timezone) - interval '5 hours') + interval '5 hours') AT TIME ZONE s.timezone,
        coalesce((SELECT max(r.closed_at) FROM cash_registers r WHERE r.store_id = s.id AND r.id <> ${registerId} AND r.closed_at <= ${openedAt}), '-infinity'::timestamptz)
      ) AS start
      FROM stores s WHERE s.id = ${storeId}`.execute(trx);
    const start = rows[0] && new Date(rows[0].start) < openedAt ? new Date(rows[0].start) : openedAt;
    const inWindow = () => {
      let q = trx.selectFrom('orders as o').where('o.storeId', '=', storeId).where('o.placedAt', '>=', start);
      if (closedAt) q = q.where('o.placedAt', '<', closedAt);
      return q;
    };
    const valid = sql<boolean>`o.status <> 'cancelled'`;
    const metrics = [
      sql<number>`count(*) FILTER (WHERE ${valid})::int`.as('orders'),
      sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE ${valid}), 0)::int`.as('totalCents'),
    ] as const;

    const [byPayment, byChannel, other, moves, tabReceived] = await Promise.all([
      // pago em mais de uma forma: cada parte conta na sua
      inWindow()
        .innerJoinLateral(
          () =>
            sql<{ method: string | null; cents: number }>`(
              SELECT o.payment_method::text AS method, o.total_cents - payment_parts_cents(o.payment_parts) AS cents
               WHERE o.payment_parts IS NULL OR o.total_cents > payment_parts_cents(o.payment_parts)
              UNION ALL
              SELECT x.method, x.cents FROM jsonb_to_recordset(o.payment_parts) AS x(method text, cents int) WHERE o.payment_parts IS NOT NULL)`.as('p'),
          (j) => j.onTrue(),
        )
        .select(['p.method as paymentMethod', sql<number>`count(DISTINCT o.id) FILTER (WHERE ${valid})::int`.as('orders'), sql<number>`coalesce(sum(p.cents) FILTER (WHERE ${valid}), 0)::int`.as('totalCents')])
        .groupBy('p.method')
        .execute(),
      inWindow().select(['o.channel', ...metrics]).groupBy('o.channel').execute(),
      inWindow()
        .select([
          ...metrics,
          sql<number>`count(*) FILTER (WHERE ${valid} AND NOT o.is_paid)::int`.as('unpaidOrders'),
          sql<number>`coalesce(sum(o.total_cents - payment_parts_cents(o.payment_parts)) FILTER (WHERE ${valid} AND NOT o.is_paid), 0)::int`.as('unpaidCents'),
          sql<number>`count(*) FILTER (WHERE o.status = 'cancelled')::int`.as('cancelledOrders'),
          sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE o.status = 'cancelled'), 0)::int`.as('cancelledCents'),
          sql<number>`count(*) FILTER (WHERE o.status IN ('placed', 'preparing', 'dispatch'))::int`.as('inProgress'),
          sql<number>`coalesce(sum(o.service_fee_cents) FILTER (WHERE ${valid}), 0)::int`.as('serviceFee'),
          sql<number>`count(*) FILTER (WHERE ${valid} AND o.placed_at < ${openedAt})::int`.as('early'),
          sql<number>`coalesce(sum(o.subtotal_cents) FILTER (WHERE ${valid}), 0)::int`.as('items'),
          sql<number>`coalesce(sum(o.delivery_fee_cents) FILTER (WHERE ${valid}), 0)::int`.as('deliveryFee'),
          sql<number>`coalesce(sum(o.extra_fee_cents) FILTER (WHERE ${valid}), 0)::int`.as('extraFee'),
          sql<number>`coalesce(sum(o.discount_cents) FILTER (WHERE ${valid}), 0)::int`.as('discount'),
          sql<number>`coalesce(sum(o.total_cents - payment_parts_cents(o.payment_parts)) FILTER (WHERE ${valid} AND NOT o.is_paid AND o.payment_method = 'cash'), 0)::int`.as('cashUnpaid'),
        ])
        .executeTakeFirstOrThrow(),
      trx
        .selectFrom('cashMovements as m')
        .select([
          sql<number>`coalesce(sum(m.amount_cents) FILTER (WHERE m.kind = 'withdrawal'), 0)::int`.as('withdrawals'),
          sql<number>`coalesce(sum(m.amount_cents) FILTER (WHERE m.kind = 'deposit'), 0)::int`.as('deposits'),
        ])
        .where('m.registerId', '=', registerId)
        .executeTakeFirstOrThrow(),
      this.tabReceived(trx, registerId),
    ]);

    const cashSalesCents = byPayment.find((p) => p.paymentMethod === 'cash')?.totalCents ?? 0;
    const byTotal = <T extends Line>(a: T, b: T) => b.totalCents - a.totalCents || b.orders - a.orders;
    return {
      orders: other.orders,
      salesCents: other.totalCents,
      byPayment: byPayment.filter((p) => p.orders > 0).sort(byTotal),
      byChannel: byChannel.filter((c) => c.orders > 0).sort(byTotal),
      unpaid: { orders: other.unpaidOrders, totalCents: other.unpaidCents },
      cancelled: { orders: other.cancelledOrders, totalCents: other.cancelledCents },
      inProgress: other.inProgress,
      serviceFeeCents: other.serviceFee,
      itemsCents: other.items,
      deliveryFeeCents: other.deliveryFee,
      extraFeeCents: other.extraFee,
      discountCents: other.discount,
      cashUnpaidCents: other.cashUnpaid,
      earlyOrders: other.early,
      tabReceived,
      cashSalesCents,
      withdrawalsCents: moves.withdrawals,
      depositsCents: moves.deposits,
      openingCents,
      expectedCashCents: openingCents + cashSalesCents + moves.deposits - moves.withdrawals,
    };
  }
}

/** Soma dos caixas do período (por pagamento e por plataforma). */
function totalsOf(list: CashSummary[]) {
  const merge = <K extends string>(rows: (Line & Record<K, string | null>)[], key: K) => {
    const map = new Map<string | null, Line>();
    for (const r of rows) {
      const cur = map.get(r[key]) ?? { orders: 0, totalCents: 0 };
      map.set(r[key], { orders: cur.orders + r.orders, totalCents: cur.totalCents + r.totalCents });
    }
    return [...map.entries()].map(([k, v]) => ({ [key]: k, ...v })).sort((a, b) => b.totalCents - a.totalCents);
  };
  const sum = (f: (s: CashSummary) => number) => list.reduce((n, s) => n + f(s), 0);
  return {
    registers: list.length,
    orders: sum((s) => s.orders),
    salesCents: sum((s) => s.salesCents),
    serviceFeeCents: sum((s) => s.serviceFeeCents ?? 0),
    unpaidCents: sum((s) => s.unpaid.totalCents),
    cancelledCents: sum((s) => s.cancelled.totalCents),
    withdrawalsCents: sum((s) => s.withdrawalsCents),
    depositsCents: sum((s) => s.depositsCents),
    tabReceivedCents: sum((s) => (s.tabReceived ?? []).reduce((n, t) => n + t.totalCents, 0)),
    byPayment: merge(list.flatMap((s) => s.byPayment), 'paymentMethod'),
    byChannel: merge(list.flatMap((s) => s.byChannel), 'channel'),
  };
}
