import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { sql, type ExpressionBuilder } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import type { DB, OrderStatus } from '../db/types';
import { CartError, priceCart } from '../catalog/pricing';
import { loadPricingData } from '../catalog/pricing-data';
import { ManualOrderDto } from './manual-order.dto';
import { insertOrderItems } from './order-items';
import { routeStarted } from '../deliveries/route-state';
import { refreshPendingCourierFees, removeFromRoute, syncDeliveryOnStatus } from '../deliveries/delivery-sync';

/**
 * Movimentos permitidos no kanban:
 * - avançar quantas etapas quiser (ex.: pedido de balcão direto para Concluído);
 * - voltar uma etapa (corrigir clique errado);
 * - cancelar enquanto não estiver concluído. Cancelado é final.
 */
const STEPS: OrderStatus[] = ['placed', 'preparing', 'dispatch', 'completed'];
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  placed: ['preparing', 'dispatch', 'completed', 'cancelled'],
  preparing: ['dispatch', 'completed', 'placed', 'cancelled'],
  dispatch: ['completed', 'preparing', 'cancelled'],
  completed: ['dispatch'],
  cancelled: [],
};

const LABELS: Record<OrderStatus, string> = {
  placed: 'Pedido',
  preparing: 'Fazendo',
  dispatch: 'Entrega',
  completed: 'Concluído',
  cancelled: 'Cancelado',
};

/** Entregador da rota mais recente do pedido (null se ainda não saiu). */
const courierOf = (eb: ExpressionBuilder<DB & { o: DB['orders'] }, 'o'>) =>
  eb
    .selectFrom('deliveryOrders as dor')
    .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
    .leftJoin('couriers as c', 'c.id', 'd.courierId')
    .select(sql<string>`coalesce(c.name, 'Sem entregador definido')`.as('n'))
    .whereRef('dor.orderId', '=', 'o.id')
    .orderBy('d.createdAt', 'desc')
    .limit(1)
    .as('courierName');

/** Rota em andamento do pedido já saiu? (null = não está numa rota aberta) */
const routeStartedOf = (eb: ExpressionBuilder<DB & { o: DB['orders'] }, 'o'>) =>
  eb
    .selectFrom('deliveryOrders as dor')
    .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
    .select(routeStarted('d').as('s'))
    .whereRef('dor.orderId', '=', 'o.id')
    .where('d.status', 'in', ['assigned', 'on_route'])
    .limit(1)
    .as('routeStarted');

const CARD_COLUMNS = [
  'o.id',
  'o.number',
  'o.status',
  'o.channel',
  'o.externalDisplayId',
  'o.type',
  'o.customerName',
  'o.customerPhone',
  'o.deliveryAddress',
  'o.tableLabel',
  'o.subtotalCents',
  'o.deliveryFeeCents',
  'o.discountCents',
  'o.couponCode',
  'o.totalCents',
  'o.paymentMethod',
  'o.changeForCents',
  'o.isPaid',
  'o.notes',
  'o.cancelReason',
  'o.placedAt',
  'o.preparingAt',
  'o.dispatchedAt',
  'o.completedAt',
  'o.cancelledAt',
  'o.estimatedReadyAt',
  'o.estimatedDeliveryAt',
  'o.updatedAt',
  'o.scheduledFor',
  'o.loyaltyReward',
] as const;

@Injectable()
export class OrdersService {
  constructor(private readonly database: DatabaseService) {}

  /**
   * Quadro da loja: pedidos em andamento + concluídos/cancelados recentes
   * (últimas `recentHours` horas), já com itens.
   */
  board(user: AuthUser, storeId: string, recentHours = 12) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const orders = await trx
        .selectFrom('orders as o')
        .select(CARD_COLUMNS)
        .select(courierOf)
        .select(routeStartedOf)
        .where('o.storeId', '=', storeId)
        .where((eb) =>
          eb.or([
            eb('o.status', 'in', ['placed', 'preparing', 'dispatch']),
            eb('o.updatedAt', '>', sql<Date>`now() - make_interval(hours => ${recentHours})`),
          ]),
        )
        .orderBy('o.placedAt')
        .execute();
      return this.withItems(trx, orders);
    });
  }

  async get(user: AuthUser, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const order = await trx
        .selectFrom('orders as o')
        .select(CARD_COLUMNS)
        .select(courierOf)
        .select(routeStartedOf)
        .select([
          'o.storeId',
          'o.deliveryLocationSource as locationSource',
          sql<number | null>`ST_Y(o.delivery_location::geometry)`.as('deliveryLat'),
          sql<number | null>`ST_X(o.delivery_location::geometry)`.as('deliveryLng'),
        ])
        .where('o.id', '=', id)
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      const [withItems] = await this.withItems(trx, [order]);
      const history = await trx
        .selectFrom('orderStatusHistory as h')
        .leftJoin('users as u', 'u.id', 'h.changedBy')
        .select(['h.fromStatus', 'h.toStatus', 'h.reason', 'h.createdAt', 'u.name as changedByName'])
        .where('h.orderId', '=', id)
        .orderBy('h.id')
        .execute();
      const review = await trx.selectFrom('orderReviews').select(['rating', 'comment', 'createdAt']).where('orderId', '=', id).executeTakeFirst();
      return { ...withItems, history, review: review ?? null };
    });
  }

  async setStatus(user: AuthUser, id: string, status: OrderStatus, reason?: string) {
    if (status === 'cancelled') {
      if (user.role === 'kitchen') throw new ForbiddenException('A cozinha não pode cancelar pedidos');
      if (!reason?.trim()) throw new BadRequestException('Informe o motivo do cancelamento');
    }
    await this.database.withTenant(user, async (trx) => {
      // trava a linha para dois atendentes não moverem o mesmo pedido ao mesmo tempo
      const order = await trx
        .selectFrom('orders')
        .select(['status', 'preparingAt', 'dispatchedAt'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      if (order.status === status) return;
      if (!TRANSITIONS[order.status].includes(status)) {
        throw new BadRequestException(`Não é possível mover de "${LABELS[order.status]}" para "${LABELS[status]}"`);
      }
      const from = STEPS.indexOf(order.status);
      const to = STEPS.indexOf(status);
      const back = status !== 'cancelled' && to < from;
      const now = new Date();
      await trx
        .updateTable('orders')
        .set({
          status,
          cancelReason: status === 'cancelled' ? reason!.trim() : null,
          // ao pular etapas, registra as etapas puladas no mesmo horário
          ...(!back && to > STEPS.indexOf('preparing') && !order.preparingAt ? { preparingAt: now } : {}),
          ...(!back && to > STEPS.indexOf('dispatch') && !order.dispatchedAt ? { dispatchedAt: now } : {}),
          // ao voltar uma etapa, limpa o horário da etapa desfeita
          ...(back && order.status === 'preparing' ? { preparingAt: null } : {}),
          ...(back && order.status === 'dispatch' ? { dispatchedAt: null } : {}),
          ...(order.status === 'completed' ? { completedAt: null } : {}),
        })
        .where('id', '=', id)
        .execute();
      await syncDeliveryOnStatus(trx, id, order.status, status);
    });
    return this.get(user, id);
  }

  async setPaid(user: AuthUser, id: string, isPaid: boolean) {
    const res = await this.database.withTenant(user, (trx) =>
      trx.updateTable('orders').set({ isPaid }).where('id', '=', id).executeTakeFirst(),
    );
    if (!res.numUpdatedRows) throw new NotFoundException('Pedido não encontrado');
    return this.get(user, id);
  }

  // ------------------------------------------------------ pedido pelo painel

  /** Gestor lança um pedido (balcão, mesa, telefone, WhatsApp ou digitado de outra plataforma). */
  async createManual(user: AuthUser, storeId: string, dto: ManualOrderDto) {
    const id = await this.database.withTenant(user, async (trx) => {
      const store = await trx
        .selectFrom('stores')
        .select(['id', 'city', 'state', 'deliveryTimeMin', 'deliveryTimeMax', 'pickupTimeMin', 'pickupTimeMax'])
        .where('id', '=', storeId)
        .executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');

      const fields = await this.buildOrderFields(trx, user, storeId, store, dto);
      const { n: number } = await sql<{ n: number }>`SELECT next_order_number(${storeId}) AS n`.execute(trx).then((r) => r.rows[0]);
      const startPreparing = dto.startPreparing ?? true;
      const now = Date.now();
      const minutes = (m: number) => new Date(now + m * 60_000);
      const extra = fields.extraTimeMin;

      const order = await trx
        .insertInto('orders')
        .values({
          ...fields.values,
          tenantId: user.tenantId,
          storeId,
          number,
          channel: dto.channel,
          createdBy: user.userId,
          status: startPreparing ? 'preparing' : 'placed',
          preparingAt: startPreparing ? new Date(now) : null,
          estimatedReadyAt: minutes(dto.type === 'delivery' ? store.deliveryTimeMin : store.pickupTimeMin),
          estimatedDeliveryAt: minutes(dto.type === 'delivery' ? store.deliveryTimeMax + extra : store.pickupTimeMax),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await insertOrderItems(trx, user.tenantId, order.id, fields.items);
      return order.id;
    });
    return this.get(user, id);
  }

  /** Altera produtos, dados de entrega, pagamento etc. de um pedido em andamento. */
  async updateOrder(user: AuthUser, id: string, dto: ManualOrderDto) {
    await this.database.withTenant(user, async (trx) => {
      const current = await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .select(['o.status', 'o.storeId', 'o.channel', 's.city', 's.state'])
        .where('o.id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!current) throw new NotFoundException('Pedido não encontrado');
      if (current.status === 'completed' || current.status === 'cancelled') {
        throw new BadRequestException('Pedidos concluídos ou cancelados não podem ser alterados');
      }
      const fields = await this.buildOrderFields(trx, user, current.storeId, current, dto);
      await trx
        .updateTable('orders')
        .set({
          ...fields.values,
          // pedido do catálogo continua sendo do catálogo; os demais podem trocar de canal
          channel: current.channel === 'catalog' ? 'catalog' : dto.channel,
        })
        .where('id', '=', id)
        .execute();
      if (dto.type !== 'delivery') await removeFromRoute(trx, id);
      // a taxa de entrega pode ter mudado: atualiza o valor do entregador (se ainda não foi pago)
      else await refreshPendingCourierFees(trx, { orderId: id });
      await trx.deleteFrom('orderItems').where('orderId', '=', id).execute(); // opções caem junto (cascade)
      await insertOrderItems(trx, user.tenantId, id, fields.items);
    });
    return this.get(user, id);
  }

  /** Valida e calcula tudo que é comum entre criar e editar. */
  private async buildOrderFields(
    trx: Trx,
    user: AuthUser,
    storeId: string,
    store: { city: string; state: string },
    dto: ManualOrderDto,
  ) {
    // preços sempre recalculados pelo cardápio; o gestor pode vender item esgotado ou fora do catálogo
    const pricingData = await loadPricingData(trx, storeId, dto.items);
    let cart: ReturnType<typeof priceCart>;
    try {
      cart = priceCart(dto.items, pricingData, { enforceAvailability: false, enforceSellable: false });
    } catch (e) {
      if (e instanceof CartError) throw new UnprocessableEntityException({ message: e.message, itemIndex: e.itemIndex });
      throw e;
    }

    let deliveryFeeCents = 0;
    let extraTimeMin = 0;
    let neighborhoodId: string | null = null;
    let deliveryAddress: Record<string, string | null> | null = null;
    if (dto.type === 'delivery') {
      const a = dto.address;
      if (!a) throw new BadRequestException('Informe o endereço de entrega');
      let neighborhoodName = a.neighborhoodName?.trim() || null;
      if (a.neighborhoodId) {
        const n = await trx
          .selectFrom('deliveryNeighborhoods')
          .select(['id', 'name', 'feeCents', 'extraTimeMin'])
          .where('id', '=', a.neighborhoodId)
          .where('storeId', '=', storeId)
          .executeTakeFirst();
        if (!n) throw new BadRequestException('Bairro não cadastrado nesta loja');
        neighborhoodId = n.id;
        neighborhoodName = n.name;
        deliveryFeeCents = n.feeCents;
        extraTimeMin = n.extraTimeMin;
      }
      if (!neighborhoodName) throw new BadRequestException('Informe o bairro');
      if (dto.deliveryFeeCents !== undefined) deliveryFeeCents = dto.deliveryFeeCents;
      deliveryAddress = {
        zipCode: a.zipCode ?? null,
        street: a.street.trim(),
        number: a.number.trim(),
        complement: a.complement?.trim() || null,
        reference: a.reference?.trim() || null,
        neighborhood: neighborhoodName,
        city: store.city,
        state: store.state,
      };
    }

    const discountCents = dto.discountCents ?? 0;
    const totalCents = cart.subtotalCents + deliveryFeeCents - discountCents;
    if (totalCents < 0) throw new BadRequestException('O desconto é maior que o valor do pedido');
    if (dto.paymentMethod === 'cash' && dto.changeForCents && dto.changeForCents < totalCents) {
      throw new BadRequestException('O troco deve ser para um valor maior que o total');
    }

    // cliente: com telefone, vira cadastro (reaproveitado nos próximos pedidos)
    const phone = dto.customer.phone?.replace(/\D/g, '') || null;
    const table = dto.type === 'dine_in' ? dto.tableLabel?.trim() || null : null;
    const name =
      dto.customer.name?.trim() ||
      (table ? `Mesa ${table}` : dto.type === 'dine_in' ? 'Consumo no balcão' : dto.type === 'pickup' ? 'Retirada no balcão' : '');
    if (!name) throw new BadRequestException('Informe o nome do cliente');
    let customerId: string | null = null;
    if (phone) {
      const c = await trx
        .insertInto('customers')
        .values({ tenantId: user.tenantId, name, phone })
        .onConflict((oc) => oc.columns(['tenantId', 'phone']).doUpdateSet({ name }))
        .returning('id')
        .executeTakeFirstOrThrow();
      customerId = c.id;
    }

    const isMarketplace = !['counter', 'phone', 'whatsapp'].includes(dto.channel);
    return {
      items: cart.items,
      extraTimeMin,
      values: {
        type: dto.type,
        externalDisplayId: dto.externalDisplayId?.trim() || null,
        customerId,
        customerName: name,
        customerPhone: phone,
        deliveryAddress,
        neighborhoodId,
        tableLabel: table,
        subtotalCents: cart.subtotalCents,
        deliveryFeeCents,
        discountCents,
        totalCents,
        paymentMethod: dto.paymentMethod,
        changeForCents: dto.paymentMethod === 'cash' ? (dto.changeForCents ?? null) : null,
        // pago no app da plataforma ou online: já entra como pago
        isPaid: dto.isPaid ?? (dto.paymentMethod === 'marketplace' || dto.paymentMethod === 'online' || (isMarketplace && dto.paymentMethod !== 'cash')),
        notes: dto.notes?.trim() || null,
      },
    };
  }

  /** Confere se a loja existe para este tenant (usado também pelo stream em tempo real). */
  assertStoreAccess(user: AuthUser, storeId: string) {
    return this.database.withTenant(user, (trx) => this.assertStore(trx, storeId));
  }

  // --------------------------------------------------------------- internos

  private async assertStore(trx: Trx, storeId: string) {
    const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');
  }

  private async withItems<T extends { id: string }>(trx: Trx, orders: T[]) {
    if (!orders.length) return [];
    const ids = orders.map((o) => o.id);
    const items = await trx
      .selectFrom('orderItems')
      .select(['id', 'orderId', 'productId', 'pizza', 'name', 'quantity', 'unitPriceCents', 'totalCents', 'notes'])
      .where('orderId', 'in', ids)
      .orderBy('id')
      .execute();
    const options = items.length
      ? await trx
          .selectFrom('orderItemOptions')
          .select(['orderItemId', 'optionId', 'groupName', 'name', 'quantity', 'unitPriceCents'])
          .where(
            'orderItemId',
            'in',
            items.map((i) => i.id),
          )
          .execute()
      : [];
    return orders.map((o) => ({
      ...o,
      items: items
        .filter((i) => i.orderId === o.id)
        .map(({ orderId: _o, ...i }) => ({
          ...i,
          options: options.filter((x) => x.orderItemId === i.id).map(({ orderItemId: _i, ...x }) => x),
        })),
    }));
  }
}
