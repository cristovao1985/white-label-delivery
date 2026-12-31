import { Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { assertModuleEnabled } from '../common/integration-access';
import { DatabaseService, Trx } from '../db/database.service';
import { OrdersService } from './orders.service';

/** Telas da cozinha. "none" (só na categoria) = o item não passa pela cozinha. */
export const KITCHEN_STATIONS = ['kitchen', 'kitchen2', 'grill', 'bar'] as const;
export type KitchenStation = (typeof KITCHEN_STATIONS)[number];
type Done = Partial<Record<KitchenStation, string>>;

/** pedidos prontos que ainda aparecem na lista "Prontos" do monitor (para desfazer um toque errado) */
const RECENT_MINUTES = 30;

/**
 * Monitor da cozinha (KDS): pedidos em preparo com os itens de cada tela.
 * Cada tela marca a sua parte como pronta; quando todas terminam, o pedido fica pronto na cozinha.
 * Retirada e consumo no local passam para a coluna Entrega ("pronto"); entrega continua em Fazendo
 * até a loja despachar (para o iFood e a 99 não receberem "saiu para entrega" antes da hora).
 */
@Injectable()
export class KitchenService {
  constructor(
    private readonly database: DatabaseService,
    private readonly orders: OrdersService,
  ) {}

  async list(user: AuthUser, storeId: string) {
    await assertModuleEnabled(this.database.db, storeId, 'kds');
    return this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const orders = await trx
        .selectFrom('orders as o')
        .leftJoin('waiters as w', 'w.id', 'o.waiterId')
        .select([
          'o.id',
          'o.number',
          'o.status',
          'o.channel',
          'o.externalDisplayId',
          'o.type',
          'o.customerName',
          'o.tableLabel',
          'o.notes',
          'o.placedAt',
          'o.preparingAt',
          'o.scheduledFor',
          'o.kitchenDone',
          'o.kitchenReadyAt',
          'o.kitchenSince',
          'w.name as waiterName',
        ])
        .where('o.storeId', '=', storeId)
        .where((eb) =>
          eb.or([
            eb('o.status', '=', 'preparing'),
            eb.and([eb('o.status', '!=', 'cancelled'), eb('o.kitchenReadyAt', '>', sql<Date>`now() - make_interval(mins => ${RECENT_MINUTES})`)]),
          ]),
        )
        .orderBy('o.preparingAt')
        .orderBy('o.placedAt')
        .execute();
      const items = await this.items(trx, orders.map((o) => o.id));
      return orders.map((o) => {
        const own = items.filter((i) => i.orderId === o.id);
        return {
          ...o,
          // comanda que recebeu mais itens: só aparece o que ainda falta preparar
          hasAdded: own.some((i) => i.kitchenDoneQty > 0),
          items: own.filter((i) => i.quantity > i.kitchenDoneQty).map(({ orderId: _o, kitchenDoneQty, ...i }) => ({ ...i, quantity: Math.round((i.quantity - kitchenDoneQty) * 100) / 100 })),
        };
      });
    });
  }

  /** Marca (ou desmarca) a parte de uma tela, ou do pedido inteiro ("all"). */
  async mark(user: AuthUser, id: string, station: KitchenStation | 'all', done: boolean, deviceId?: string) {
    const res = await this.database.withTenant(user, async (trx) => {
      const order = await trx
        .selectFrom('orders')
        .select(['status', 'type', 'kitchenDone', 'kitchenReadyAt', 'storeId'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      if (!deviceId) await assertModuleEnabled(this.database.db, order.storeId, 'kds');
      const present = [...new Set((await this.items(trx, [id])).map((i) => i.station))].filter((s): s is KitchenStation => s !== 'none');
      const cur = (order.kitchenDone ?? {}) as Done;
      const next: Done = { ...cur };
      const now = new Date().toISOString();
      for (const s of station === 'all' ? present : [station]) {
        if (done) next[s] ??= now;
        else delete next[s];
      }
      const allDone = present.length > 0 && present.every((s) => next[s]);
      const readyAt = allDone ? (order.kitchenReadyAt ?? new Date()) : null;
      await trx
        .updateTable('orders')
        .set({ kitchenDone: JSON.stringify(next), kitchenReadyAt: readyAt })
        .where('id', '=', id)
        .execute();
      // quem marcou: aparelho do monitor ou usuário do painel
      await trx
        .insertInto('kitchenMarks')
        .values({ tenantId: user.tenantId, orderId: id, station, done, deviceId: deviceId ?? null, userId: user.userId || null })
        .execute();
      return { ...order, allDone, wasReady: !!order.kitchenReadyAt };
    });
    // retirada e no local: "pronto" na coluna Entrega (e volta, se a cozinha desfizer)
    if (res.type !== 'delivery') {
      if (res.allDone && res.status === 'preparing') await this.orders.setStatus(user, id, 'dispatch');
      if (!res.allDone && res.wasReady && res.status === 'dispatch') await this.orders.setStatus(user, id, 'preparing');
    }
    return { ok: true, ready: res.allDone };
  }

  /** Itens com a tela de cada um: a da categoria do produto (ou da pizza); sem cadastro, a cozinha. */
  private items(trx: Trx, orderIds: string[]) {
    if (!orderIds.length) return Promise.resolve([]);
    return trx
      .selectFrom('orderItems as i')
      .leftJoin('products as p', 'p.id', 'i.productId')
      .leftJoin('categories as c', 'c.id', 'p.categoryId')
      .leftJoin('categories as pc', (j) => j.on(sql<boolean>`pc.id::text = i.pizza->>'categoryId'`))
      .select([
        'i.id',
        'i.orderId',
        'i.name',
        'i.quantity',
        'i.kitchenDoneQty',
        'i.soldByWeight',
        'i.notes',
        'i.pizza',
        sql<KitchenStation | 'none'>`coalesce(c.kitchen_station, pc.kitchen_station, 'kitchen')`.as('station'),
        (eb) =>
          eb
            .selectFrom('orderItemOptions as x')
            .select(sql<{ groupName: string; name: string; quantity: number }[]>`coalesce(json_agg(json_build_object('groupName', x.group_name, 'name', x.name, 'quantity', x.quantity)), '[]')`.as('o'))
            .whereRef('x.orderItemId', '=', 'i.id')
            .as('options'),
      ])
      .where('i.orderId', 'in', orderIds)
      .orderBy('i.id')
      .execute();
  }
}
