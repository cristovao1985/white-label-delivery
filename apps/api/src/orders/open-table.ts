import { BadRequestException } from '@nestjs/common';
import { sql } from 'kysely';
import type { Trx } from '../db/database.service';
import { needsPreparation } from './kitchen-added';

/*
 * Mesa aberta sem itens: o cliente sentou, a comanda foi impressa e ainda não pediu nada.
 * Fica em "Consumindo" (nada para a cozinha fazer); no primeiro item que precisa de preparo entra na fila como um
 * pedido novo.
 */

/** código de barras da comanda impressa (990 + número do pedido): identifica a conta, não é número de mesa */
export function assertTableLabel(label: string) {
  if (/^990\d{7}$/.test(label)) throw new BadRequestException('Este código é de uma comanda já impressa. Informe o número da mesa.');
}

export const NO_ITEMS_REASON = 'Mesa liberada sem consumo';

export async function hasItems(trx: Trx, orderId: string) {
  return !!(await trx.selectFrom('orderItems').select('id').where('orderId', '=', orderId).limit(1).executeTakeFirst());
}

/** Uma abertura (ou troca) de mesa por vez na loja: dois aparelhos não abrem a mesma mesa. */
export const lockTables = (trx: Trx, storeId: string) => sql`SELECT pg_advisory_xact_lock(hashtextextended(${'mesa:' + storeId}, 0))`.execute(trx);

type RoundStore = { autoPrepareManual: boolean; pickupTimeMin: number; pickupTimeMax: number };

/** Chegaram os primeiros itens: a conta entra na fila, com o prazo contado a partir de agora. Sem preparo, segue em "Consumindo". */
export async function startFirstRound(trx: Trx, orderId: string, store: RoundStore) {
  if (!(await needsPreparation(trx, orderId))) return;
  const now = Date.now();
  await trx
    .updateTable('orders')
    .set({
      status: store.autoPrepareManual ? 'preparing' : 'placed',
      preparingAt: store.autoPrepareManual ? new Date(now) : null,
      dispatchedAt: null,
      estimatedReadyAt: new Date(now + store.pickupTimeMin * 60_000),
      estimatedDeliveryAt: new Date(now + store.pickupTimeMax * 60_000),
    })
    .where('id', '=', orderId)
    .execute();
}
