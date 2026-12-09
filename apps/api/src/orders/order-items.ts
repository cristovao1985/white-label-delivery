import type { PricedItem } from '../catalog/pricing';
import type { Trx } from '../db/database.service';

/** Grava os itens (com snapshot de nome e preço) e as opções escolhidas de um pedido. */
export async function insertOrderItems(trx: Trx, tenantId: string, orderId: string, items: PricedItem[]) {
  for (const item of items) {
    const row = await trx
      .insertInto('orderItems')
      .values({
        tenantId,
        orderId,
        productId: item.productId,
        pizza: item.pizza ? JSON.stringify(item.pizza) : null,
        name: item.name,
        unitPriceCents: item.unitPriceCents,
        quantity: item.quantity,
        soldByWeight: item.soldByWeight,
        totalCents: item.totalCents,
        notes: item.notes,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (item.options.length) {
      await trx
        .insertInto('orderItemOptions')
        .values(
          item.options.map((o) => ({
            tenantId,
            orderItemId: row.id,
            optionId: o.optionId,
            groupName: o.groupName,
            name: o.name,
            unitPriceCents: o.unitPriceCents,
            quantity: o.quantity,
          })),
        )
        .execute();
    }
  }
}
