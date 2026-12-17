import { BadRequestException } from '@nestjs/common';
import { sql } from 'kysely';
import { brl } from '../common/money';
import type { Trx } from '../db/database.service';

export const TAB_METHODS = ['cash', 'pix', 'credit_card', 'debit_card', 'payroll', 'courier', 'other'] as const;
export type TabMethod = (typeof TAB_METHODS)[number];

/** quanto do pedido já foi recebido (usar com orders como "o") */
export const tabPaidCents = sql<number>`coalesce((SELECT sum(tp.amount_cents) FROM tab_payment_orders tp WHERE tp.order_id = o.id), 0)::int`;

/** quanto do lançamento já foi recebido (usar com tab_charges como "t") */
export const chargePaidCents = sql<number>`coalesce((SELECT sum(tp.amount_cents) FROM tab_payment_charges tp WHERE tp.charge_id = t.id), 0)::int`;

/** Pedido no fiado ou lançamento direto na conta (dívida antiga, cobrança, vale). */
export interface TabItem {
  type: 'order' | 'charge';
  id: string;
  /** só pedido */
  number: number | null;
  /** só lançamento */
  kind: 'debt' | 'advance' | null;
  description: string | null;
  storeId: string;
  customerId: string;
  courierId: string | null;
  placedAt: Date;
  totalCents: number;
  openCents: number;
}
interface TabFilter {
  customerId?: string;
  courierIds?: string[];
  storeId?: string;
}

export const chargeLabel = (c: { kind: string | null; description: string | null }) =>
  c.kind === 'advance' ? `Vale${c.description ? `: ${c.description}` : ''}` : (c.description ?? 'Dívida anterior');
export const tabItemLabel = (i: TabItem) => (i.number != null ? `#${i.number}` : chargeLabel(i));

/** Tudo em aberto na conta, do mais antigo para o mais novo. lock: para receber (uma baixa por vez em cada conta). */
export async function openTabItems(trx: Trx, f: TabFilter, lock = false): Promise<TabItem[]> {
  if (f.courierIds && !f.courierIds.length) return [];
  if (lock) {
    await trx
      .selectFrom('customers')
      .select('id')
      .$if(!!f.customerId, (q) => q.where('id', '=', f.customerId!))
      .$if(!!f.courierIds, (q) => q.where('courierId', 'in', f.courierIds!))
      .orderBy('id')
      .forUpdate()
      .execute();
  }
  const orders = await openTabOrders(trx, f).$if(lock, (q) => q.forUpdate('o')).execute();
  const charges = await trx
    .selectFrom('tabCharges as t')
    .innerJoin('customers as c', 'c.id', 't.customerId')
    .select(['t.id', 't.kind', 't.description', 't.storeId', 't.customerId', 'c.courierId', 't.occurredAt', 't.amountCents', sql<number>`(t.amount_cents - ${chargePaidCents})::int`.as('openCents')])
    .where(sql<boolean>`t.amount_cents > ${chargePaidCents}`)
    .$if(!!f.customerId, (q) => q.where('t.customerId', '=', f.customerId!))
    .$if(!!f.courierIds, (q) => q.where('c.courierId', 'in', f.courierIds!))
    .$if(!!f.storeId, (q) => q.where('t.storeId', '=', f.storeId!))
    .execute();
  return [
    ...orders.map((o) => ({ ...o, type: 'order' as const, kind: null, description: null, customerId: o.customerId! })),
    ...charges.map(({ occurredAt, amountCents, ...t }) => ({ ...t, type: 'charge' as const, number: null, kind: t.kind as 'debt' | 'advance', placedAt: occurredAt, totalCents: amountCents })),
  ].sort((a, b) => a.placedAt.getTime() - b.placedAt.getTime() || a.id.localeCompare(b.id));
}

function openTabOrders(trx: Trx, f: TabFilter) {
  let q = trx
    .selectFrom('orders as o')
    .innerJoin('customers as c', 'c.id', 'o.customerId')
    .select(['o.id', 'o.number', 'o.storeId', 'o.placedAt', 'o.totalCents', 'o.customerId', 'c.courierId', sql<number>`(o.total_cents - ${tabPaidCents})::int`.as('openCents')])
    .where('o.paymentMethod', '=', 'tab')
    .where('o.isPaid', '=', false)
    .where('o.status', '<>', 'cancelled')
    .where('o.totalCents', '>', 0)
    .orderBy('o.placedAt')
    .orderBy('o.id');
  if (f.customerId) q = q.where('o.customerId', '=', f.customerId);
  if (f.courierIds) q = q.where('c.courierId', 'in', f.courierIds);
  if (f.storeId) q = q.where('o.storeId', '=', f.storeId);
  return q;
}

/** Reparte o valor recebido entre os itens da conta, na ordem em que vieram. */
export function spread<T extends { id: string; openCents: number }>(orders: T[], amountCents: number) {
  const out: { order: T; cents: number }[] = [];
  let left = amountCents;
  for (const order of orders) {
    const cents = Math.min(left, order.openCents);
    if (cents <= 0) continue;
    out.push({ order, cents });
    left -= cents;
  }
  return out;
}

/** Pedido quitado quando os recebimentos cobrem o total; senão volta a ficar em aberto. */
export async function refreshTabOrders(trx: Trx, orderIds: string[]) {
  if (!orderIds.length) return;
  await sql`
    UPDATE orders o SET
      is_paid = p.cents >= o.total_cents,
      tab_settled_at = CASE WHEN p.cents >= o.total_cents THEN p.at END,
      tab_settled_by = CASE WHEN p.cents >= o.total_cents THEN p.by END,
      tab_settled_with = CASE WHEN p.cents >= o.total_cents THEN p.method END
    FROM (
      SELECT x.id, coalesce(sum(tp.amount_cents), 0) AS cents, max(t.created_at) AS at,
             (array_agg(t.created_by ORDER BY t.created_at DESC))[1] AS by, (array_agg(t.method ORDER BY t.created_at DESC))[1] AS method
        FROM unnest(${orderIds}::uuid[]) AS x(id)
        LEFT JOIN tab_payment_orders tp ON tp.order_id = x.id
        LEFT JOIN tab_payments t ON t.id = tp.payment_id
       GROUP BY x.id
    ) p
    WHERE o.id = p.id AND o.payment_method = 'tab'`.execute(trx);
}

/** Apaga recebimentos e devolve os pedidos deles para "em aberto". */
export async function undoTabPayments(trx: Trx, paymentIds: string[]) {
  if (!paymentIds.length) return;
  const rows = await trx.selectFrom('tabPaymentOrders').select('orderId').where('paymentId', 'in', paymentIds).execute();
  await trx.deleteFrom('tabPayments').where('id', 'in', paymentIds).execute();
  await refreshTabOrders(trx, [...new Set(rows.map((r) => r.orderId))]);
}

/** O pedido já teve fiado recebido: valor, pagamento, cliente e cancelamento ficam travados até estornar. */
export async function assertNoTabPayment(trx: Trx, orderId: string) {
  const r = await trx.selectFrom('tabPaymentOrders').select('paymentId').where('orderId', '=', orderId).limit(1).executeTakeFirst();
  if (r) throw new BadRequestException('Este fiado já teve pagamento recebido. Estorne o recebimento em Clientes e fiado antes de mudar o pedido.');
}

/** Limite de fiado do cadastro (vazio = sem limite; zero = não vende fiado). */
export async function assertTabLimit(trx: Trx, customerId: string, newCents: number, ignoreOrderId?: string) {
  const c = await trx.selectFrom('customers').select(['name', 'tabLimitCents']).where('id', '=', customerId).forUpdate().executeTakeFirstOrThrow();
  if (c.tabLimitCents == null) return;
  if (c.tabLimitCents === 0) throw new BadRequestException(`${c.name} não compra no fiado (limite zero no cadastro)`);
  const open = (await openTabItems(trx, { customerId })).filter((o) => o.id !== ignoreOrderId).reduce((n, o) => n + o.openCents, 0);
  if (open + newCents > c.tabLimitCents) {
    throw new BadRequestException(
      `Passa do limite de fiado de ${c.name}: limite ${brl(c.tabLimitCents)}, já deve ${brl(open)}. Receba uma parte ou mude o limite no cadastro.`,
    );
  }
}
