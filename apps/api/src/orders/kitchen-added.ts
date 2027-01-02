import { sql } from 'kysely';
import type { Trx } from '../db/database.service';

type Row = { id: string; quantity: number; kitchenDoneQty: number; station: string; sig: string };

/** Itens com o local de preparo e uma "assinatura" (mesmo produto, opções e observação = mesmo item). */
function kitchenRows(trx: Trx, orderId: string): Promise<Row[]> {
  return trx
    .selectFrom('orderItems as i')
    .leftJoin('products as p', 'p.id', 'i.productId')
    .leftJoin('categories as c', 'c.id', 'p.categoryId')
    .leftJoin('categories as pc', (j) => j.on(sql<boolean>`pc.id::text = i.pizza->>'categoryId'`))
    .select([
      'i.id',
      'i.quantity',
      'i.kitchenDoneQty',
      sql<string>`coalesce(c.kitchen_station, pc.kitchen_station, 'kitchen')`.as('station'),
      sql<string>`concat_ws('|', i.product_id, i.name, i.pizza::text, i.notes,
        (select string_agg(x.group_name || ':' || x.name || ':' || x.quantity, ';' order by x.group_name, x.name) from order_item_options x where x.order_item_id = i.id))`.as('sig'),
    ])
    .where('i.orderId', '=', orderId)
    .orderBy('i.id')
    .execute();
}

/** Algum item precisa de preparo? Almoço do self-service e refrigerante não: categoria "Não passa pela cozinha". */
export async function needsPreparation(trx: Trx, orderId: string) {
  return (await kitchenRows(trx, orderId)).some((r) => r.station !== 'none');
}

/** Antes de trocar os itens: quanto de cada um a cozinha (ou o balcão) já preparou. */
export async function preparedBefore(trx: Trx, orderId: string, order: { status: string; kitchenDone: unknown }) {
  const done = (order.kitchenDone ?? {}) as Record<string, string>;
  const ready = new Map<string, number>();
  for (const r of await kitchenRows(trx, orderId)) {
    // pedido já em "Entrega": tudo o que estava nele saiu, mesmo sem marcar no monitor
    const qty = order.status === 'dispatch' || done[r.station] ? r.quantity : r.kitchenDoneQty;
    if (qty) ready.set(r.sig, (ready.get(r.sig) ?? 0) + qty);
  }
  return ready;
}

/** Depois de trocar os itens: o que é novo fica pendente no local certo, e o pedido volta para "Fazendo" se precisar. */
export async function requeueAdded(trx: Trx, orderId: string, order: { status: string; type: string; kitchenDone: unknown; kitchenReadyAt: Date | string | null }, ready: Map<string, number>) {
  // nada tinha sido preparado (o pedido inteiro continua na fila) ou a entrega já saiu
  if (!ready.size || (order.type === 'delivery' && order.status === 'dispatch')) return;
  const done = { ...((order.kitchenDone ?? {}) as Record<string, string>) };
  const now = new Date();
  const present = new Set<string>();
  const pending = new Set<string>();
  for (const r of await kitchenRows(trx, orderId)) {
    const qty = Math.min(r.quantity, ready.get(r.sig) ?? 0);
    if (qty) {
      ready.set(r.sig, ready.get(r.sig)! - qty);
      await trx.updateTable('orderItems').set({ kitchenDoneQty: qty }).where('id', '=', r.id).execute();
    }
    if (r.station === 'none') continue;
    present.add(r.station);
    if (r.quantity > qty) pending.add(r.station);
  }
  let reopened = false;
  for (const s of present) {
    if (!pending.has(s)) done[s] ??= now.toISOString();
    else if (done[s] || order.status === 'dispatch') {
      delete done[s];
      reopened = true;
    }
  }
  await trx
    .updateTable('orders')
    .set({
      kitchenDone: JSON.stringify(done),
      kitchenReadyAt: pending.size || !present.size ? null : (order.kitchenReadyAt ?? now),
      ...(reopened ? { kitchenSince: now } : {}),
      ...(pending.size && order.status === 'dispatch' && order.type !== 'delivery' ? { status: 'preparing' as const, dispatchedAt: null } : {}),
    })
    .where('id', '=', orderId)
    .execute();
}
