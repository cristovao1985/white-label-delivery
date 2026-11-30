import { BadRequestException } from '@nestjs/common';
import { sql } from 'kysely';
import type { Trx } from '../db/database.service';
import type { OrderStatus } from '../db/types';

/**
 * Mantém as rotas de entrega coerentes quando o status do pedido muda no kanban.
 * Chamado dentro da mesma transação da mudança de status.
 */
export async function syncDeliveryOnStatus(trx: Trx, orderId: string, from: OrderStatus, to: OrderStatus) {
  if (to === 'completed') {
    // entregue: marca a parada como concluída e fecha a rota se não sobrou nada pendente
    await trx.updateTable('deliveryOrders').set({ deliveredAt: sql<Date>`now()` }).where('orderId', '=', orderId).where('deliveredAt', 'is', null).execute();
    await closeFinishedRoutes(trx, orderId);
    return;
  }
  if (from === 'completed' && to === 'dispatch') {
    const paid = await trx.selectFrom('deliveryOrders').select('paymentId').where('orderId', '=', orderId).where('paymentId', 'is not', null).executeTakeFirst();
    if (paid) throw new BadRequestException('Esta entrega já foi paga ao entregador. Estorne o pagamento antes de reabrir o pedido.');
    // desfez o "entregue": reabre a parada e a rota
    const rows = await trx
      .updateTable('deliveryOrders')
      .set({ deliveredAt: null })
      .where('orderId', '=', orderId)
      .returning('deliveryId')
      .execute();
    if (rows.length) {
      await trx
        .updateTable('deliveries')
        .set({ status: 'on_route', finishedAt: null })
        .where(
          'id',
          'in',
          rows.map((r) => r.deliveryId),
        )
        .execute();
    }
    return;
  }
  if (to === 'cancelled' || to === 'placed' || to === 'preparing') {
    // saiu da etapa de entrega (voltou ou foi cancelado): tira da rota, sem pagar o entregador
    await removeFromRoute(trx, orderId);
  }
}

/** Tira o pedido da rota em aberto (se houver) e apaga/fecha a rota conforme o que sobrar. */
export async function removeFromRoute(trx: Trx, orderId: string) {
  const removed = await trx
    .deleteFrom('deliveryOrders')
    .where('orderId', '=', orderId)
    .where('deliveredAt', 'is', null)
    .returning('deliveryId')
    .execute();
  if (!removed.length) return;
  const ids = removed.map((r) => r.deliveryId);
  // rota sem nenhuma parada: apaga
  await trx
    .deleteFrom('deliveries')
    .where('id', 'in', ids)
    .where((eb) => eb.not(eb.exists(eb.selectFrom('deliveryOrders as x').select('x.orderId').whereRef('x.deliveryId', '=', 'deliveries.id'))))
    .execute();
  await recalcRouteFees(trx, ids);
  await closeRoutes(trx, ids);
}

async function closeFinishedRoutes(trx: Trx, orderId: string) {
  const rows = await trx.selectFrom('deliveryOrders').select('deliveryId').where('orderId', '=', orderId).execute();
  await closeRoutes(
    trx,
    rows.map((r) => r.deliveryId),
  );
}

/** Rota cujas paradas foram todas entregues vira "delivered". */
async function closeRoutes(trx: Trx, deliveryIds: string[]) {
  if (!deliveryIds.length) return;
  await trx
    .updateTable('deliveries')
    .set({ status: 'delivered', finishedAt: sql<Date>`now()` })
    .where('id', 'in', deliveryIds)
    .where('status', 'in', ['assigned', 'on_route'])
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('deliveryOrders as x')
            .select('x.orderId')
            .whereRef('x.deliveryId', '=', 'deliveries.id')
            .where('x.deliveredAt', 'is', null),
        ),
      ),
    )
    .execute();
}

async function recalcRouteFees(trx: Trx, deliveryIds: string[]) {
  if (!deliveryIds.length) return;
  await sql`
    UPDATE deliveries d
       SET courier_fee_cents = COALESCE((SELECT sum(courier_fee_cents) FROM delivery_orders x WHERE x.delivery_id = d.id), 0)
     WHERE d.id = ANY(${deliveryIds}::uuid[])`.execute(trx);
}
