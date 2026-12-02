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
    // entregou sem ninguém ter marcado a saída: a rota saiu (o próximo cliente passa a ver "a caminho")
    await sql`UPDATE deliveries d SET status = 'on_route', departed_at = coalesce(d.departed_at, now())
              FROM delivery_orders x WHERE x.order_id = ${orderId} AND d.id = x.delivery_id AND d.status = 'assigned'`.execute(trx);
    await closeFinishedRoutes(trx, orderId);
    await touchRouteOrders(trx, orderId);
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
export async function closeRoutes(trx: Trx, deliveryIds: string[]) {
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

/**
 * Recalcula o valor do entregador nas entregas AINDA NÃO PAGAS, pela regra atual
 * do entregador e pela taxa de entrega atual do pedido. Entregas pagas não mudam.
 * Use quando mudar a regra de pagamento de um entregador ou a taxa de um pedido.
 */
export async function refreshPendingCourierFees(trx: Trx, filter: { courierId?: string; orderId?: string }) {
  const updated = await sql<{ deliveryId: string }>`
    UPDATE delivery_orders dor
       SET courier_fee_cents = CASE c.pay_type
             WHEN 'fixed_per_delivery' THEN c.pay_value
             WHEN 'percent_of_fee'     THEN round(o.delivery_fee_cents * c.pay_value / 10000.0)::int
             ELSE 0
           END
      FROM deliveries d
      JOIN couriers c ON c.id = d.courier_id
      JOIN orders o ON true
     WHERE d.id = dor.delivery_id
       AND o.id = dor.order_id
       AND dor.payment_id IS NULL
       AND (${filter.courierId ?? null}::uuid IS NULL OR d.courier_id = ${filter.courierId ?? null}::uuid)
       AND (${filter.orderId ?? null}::uuid IS NULL OR dor.order_id = ${filter.orderId ?? null}::uuid)
    RETURNING dor.delivery_id AS "deliveryId"`.execute(trx);
  await recalcRouteFees(trx, [...new Set(updated.rows.map((r) => r.deliveryId))]);
}

export async function recalcRouteFees(trx: Trx, deliveryIds: string[]) {
  if (!deliveryIds.length) return;
  await sql`
    UPDATE deliveries d
       SET courier_fee_cents = COALESCE((SELECT sum(courier_fee_cents) FROM delivery_orders x WHERE x.delivery_id = d.id), 0)
     WHERE d.id = ANY(${deliveryIds}::uuid[])`.execute(trx);
}

/**
 * Inicia a rota (entregador no link/QR ou loja no painel). Sem efeito se já saiu.
 * Atualiza os pedidos pendentes dela para o quadro e o acompanhamento do cliente mudarem na hora.
 */
export async function startRouteTx(trx: Trx, deliveryId: string) {
  const r = await trx
    .updateTable('deliveries')
    .set({ status: 'on_route', departedAt: sql<Date>`coalesce(departed_at, now())` })
    .where('id', '=', deliveryId)
    .where('status', 'in', ['assigned', 'on_route'])
    .returning('id')
    .executeTakeFirst();
  if (!r) throw new BadRequestException('Esta rota não está em andamento');
  await sql`UPDATE orders o SET updated_at = now() FROM delivery_orders x
            WHERE x.delivery_id = ${deliveryId} AND o.id = x.order_id AND x.delivered_at IS NULL`.execute(trx);
  return { ok: true };
}

/** A parada mudou (entregue): avisa os outros pedidos da rota (o próximo cliente vê "a caminho de você"). */
async function touchRouteOrders(trx: Trx, orderId: string) {
  await sql`UPDATE orders o SET updated_at = now() FROM delivery_orders x, delivery_orders mine
            WHERE mine.order_id = ${orderId} AND x.delivery_id = mine.delivery_id AND o.id = x.order_id
              AND x.delivered_at IS NULL AND o.id <> ${orderId}`.execute(trx);
}
