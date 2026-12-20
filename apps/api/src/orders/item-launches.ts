import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import type { Trx } from '../db/database.service';

/** Parte de um item e quem lançou. Sem nome: feito pelo cliente ou antes de existir este registro. */
export interface Launch {
  userId: string | null;
  name: string | null;
  quantity: number;
  at: string | null;
}

type Row = { id: string; quantity: number; launchedBy: Launch[]; sig: string; product: string };

const round = (n: number) => Math.round(n * 100) / 100;

function itemRows(trx: Trx, orderId: string): Promise<Row[]> {
  return trx
    .selectFrom('orderItems as i')
    .select([
      'i.id',
      'i.quantity',
      sql<Launch[]>`i.launched_by`.as('launchedBy'),
      sql<string>`coalesce(i.product_id::text, i.name)`.as('product'),
      // mesmo produto e mesmas opções = mesmo item (mudar a observação não muda de quem é a venda)
      sql<string>`concat_ws('|', coalesce(i.product_id::text, i.name), i.pizza::text,
        (select string_agg(x.group_name || ':' || x.name || ':' || x.quantity, ';' order by x.group_name, x.name) from order_item_options x where x.order_item_id = i.id))`.as('sig'),
    ])
    .where('i.orderId', '=', orderId)
    .orderBy('i.id')
    .execute();
}

/** Antes de trocar os itens: de quem é cada parte (o que não tem registro continua sem dono). */
export async function launchesBefore(trx: Trx, orderId: string) {
  return (await itemRows(trx, orderId)).map((r) => {
    const missing = round(r.quantity - r.launchedBy.reduce((n, l) => n + l.quantity, 0));
    return { sig: r.sig, product: r.product, parts: [...r.launchedBy, ...(missing > 0 ? [{ userId: null, name: null, quantity: missing, at: null }] : [])] };
  });
}

/**
 * Depois de gravar os itens: o que já estava continua de quem lançou e só o que entrou agora é de `user`.
 * Diminuiu a quantidade: sai primeiro o que foi lançado por último. Trocou só a opção: continua de quem vendeu.
 */
export async function creditLaunches(trx: Trx, orderId: string, user: AuthUser, before: Awaited<ReturnType<typeof launchesBefore>> = []) {
  const rows = (await itemRows(trx, orderId)).map((r) => ({ ...r, left: r.quantity, parts: [] as Launch[] }));
  for (const key of ['sig', 'product'] as const) {
    for (const r of rows) {
      for (const b of before) {
        if (b[key] !== r[key]) continue;
        for (const p of b.parts) {
          const quantity = round(Math.min(p.quantity, r.left));
          if (quantity <= 0) continue;
          r.parts.push({ ...p, quantity });
          r.left = round(r.left - quantity);
          p.quantity = round(p.quantity - quantity);
        }
      }
    }
  }
  const who = user.supportAdminId
    ? { userId: null, name: 'Suporte' }
    : { userId: user.userId, name: (await trx.selectFrom('users').select('name').where('id', '=', user.userId).executeTakeFirst())?.name ?? null };
  const at = new Date().toISOString();
  for (const r of rows) {
    const parts = [...r.parts, ...(r.left > 0 ? [{ ...who, quantity: r.left, at }] : [])].filter((p) => p.name);
    await trx.updateTable('orderItems').set({ launchedBy: JSON.stringify(parts) }).where('id', '=', r.id).execute();
  }
}
