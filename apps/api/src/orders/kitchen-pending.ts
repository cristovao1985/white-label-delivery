import { sql, type Kysely, type Transaction } from 'kysely';
import { moduleEnabled } from '../common/integration-access';
import type { DB } from '../db/types';

/** pedidos recentes olhados para saber se a cozinha marca "pronto" no monitor */
const RECENT_ORDERS = 100;

/**
 * Pedidos no local e de retirada que a cozinha ainda não marcou como prontos: o painel pergunta antes de
 * tirar de "Fazendo", porque o pedido some do monitor. Só vale para as telas (cozinha, balcão…) em que a loja
 * costuma marcar: quem não usa o monitor, ou só olha para ele, não recebe a pergunta.
 */
export async function kitchenPending(
  trx: Transaction<DB>,
  db: Kysely<DB>,
  storeId: string,
  orders: { id: string; status: string; type: string; kitchenReadyAt: Date | string | null }[],
): Promise<Set<string>> {
  const ids = orders.filter((o) => o.status === 'preparing' && o.type !== 'delivery' && !o.kitchenReadyAt).map((o) => o.id);
  if (!ids.length || !(await moduleEnabled(db, storeId, 'kds'))) return new Set();
  const marks = await trx
    .selectFrom('kitchenMarks as k')
    .select('k.station')
    .distinct()
    .where('k.done', '=', true)
    .where('k.orderId', 'in', (eb) => eb.selectFrom('orders as r').select('r.id').where('r.storeId', '=', storeId).orderBy('r.placedAt', 'desc').limit(RECENT_ORDERS))
    .execute();
  if (!marks.length) return new Set();
  const used = new Set(marks.map((m) => m.station));
  const rows = await trx
    .selectFrom('orderItems as i')
    .innerJoin('orders as o', 'o.id', 'i.orderId')
    .leftJoin('products as p', 'p.id', 'i.productId')
    .leftJoin('categories as c', 'c.id', 'p.categoryId')
    .leftJoin('categories as pc', (j) => j.on(sql<boolean>`pc.id::text = i.pizza->>'categoryId'`))
    .select(['i.orderId', 'o.kitchenDone', sql<string>`coalesce(c.kitchen_station, pc.kitchen_station, 'kitchen')`.as('station')])
    .where('i.orderId', 'in', ids)
    .execute();
  return new Set(
    rows
      .filter((r) => r.station !== 'none' && (used.has('all') || used.has(r.station)) && !((r.kitchenDone ?? {}) as Record<string, string>)[r.station])
      .map((r) => r.orderId),
  );
}
