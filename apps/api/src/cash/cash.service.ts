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
      if (!reg) return { register: null };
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
      if (dto.kind === 'deposit' && !['change', 'other'].includes(dto.category)) throw new BadRequestException('Reforço: use troco ou outro');
      if (dto.kind === 'withdrawal' && dto.category === 'change') throw new BadRequestException('Sangria: escolha para que foi o dinheiro');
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
      const list = await Promise.all(
        regs.map(async (r) => {
          const summary = (r.summary as CashSummary | null) ?? (await this.summarize(trx, storeId, r.id, r.openedAt, null, r.openingCents));
          const { summary: _s, ...rest } = r;
          return {
            ...rest,
            summary,
            differenceCents: r.countedCashCents != null && r.expectedCashCents != null ? r.countedCashCents - r.expectedCashCents : null,
          };
        }),
      );
      return { from, to, registers: list, totals: totalsOf(list.map((r) => r.summary)) };
    });
  }

  detail(user: AuthUser, storeId: string, registerId: string) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const r = await this.registers(trx).where('r.id', '=', registerId).where('r.storeId', '=', storeId).executeTakeFirst();
      if (!r) throw new NotFoundException('Caixa não encontrado');
      const summary = (r.summary as CashSummary | null) ?? (await this.summarize(trx, storeId, r.id, r.openedAt, null, r.openingCents));
      const movements = await this.movements(trx, r.id);
      const { summary: _s, ...rest } = r;
      return {
        register: rest,
        summary,
        movements,
        differenceCents: r.countedCashCents != null && r.expectedCashCents != null ? r.countedCashCents - r.expectedCashCents : null,
      };
    });
  }

  // ------------------------------------------------------------------ internos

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
      .select(['m.id', 'm.kind', 'm.category', 'm.amountCents', 'm.description', 'm.createdAt', 'u.name as createdByName', 'c.name as courierName'])
      .where('m.registerId', '=', registerId)
      .orderBy('m.createdAt', 'desc')
      .execute();
  }

  /** Totais dos pedidos feitos entre a abertura e o fechamento (ou agora) e dos lançamentos do caixa. */
  private async summarize(trx: Trx, storeId: string, registerId: string, openedAt: Date, closedAt: Date | null, openingCents: number): Promise<CashSummary> {
    const inWindow = () => {
      let q = trx.selectFrom('orders as o').where('o.storeId', '=', storeId).where('o.placedAt', '>=', openedAt);
      if (closedAt) q = q.where('o.placedAt', '<', closedAt);
      return q;
    };
    const valid = sql<boolean>`o.status <> 'cancelled'`;
    const metrics = [
      sql<number>`count(*) FILTER (WHERE ${valid})::int`.as('orders'),
      sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE ${valid}), 0)::int`.as('totalCents'),
    ] as const;

    const [byPayment, byChannel, other, moves] = await Promise.all([
      inWindow().select(['o.paymentMethod', ...metrics]).groupBy('o.paymentMethod').execute(),
      inWindow().select(['o.channel', ...metrics]).groupBy('o.channel').execute(),
      inWindow()
        .select([
          ...metrics,
          sql<number>`count(*) FILTER (WHERE ${valid} AND NOT o.is_paid)::int`.as('unpaidOrders'),
          sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE ${valid} AND NOT o.is_paid), 0)::int`.as('unpaidCents'),
          sql<number>`count(*) FILTER (WHERE o.status = 'cancelled')::int`.as('cancelledOrders'),
          sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE o.status = 'cancelled'), 0)::int`.as('cancelledCents'),
          sql<number>`count(*) FILTER (WHERE o.status IN ('placed', 'preparing', 'dispatch'))::int`.as('inProgress'),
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
    withdrawalsCents: sum((s) => s.withdrawalsCents),
    depositsCents: sum((s) => s.depositsCents),
    byPayment: merge(list.flatMap((s) => s.byPayment), 'paymentMethod'),
    byChannel: merge(list.flatMap((s) => s.byChannel), 'channel'),
  };
}
