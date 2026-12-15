import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { sql, type ExpressionBuilder } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { assertModuleEnabled } from '../common/integration-access';
import { DatabaseService, Trx } from '../db/database.service';
import type { DB, OrderStatus, PaymentMethod } from '../db/types';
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

/** Formas que dá para escolher na hora de receber (fiado tem baixa própria, em Caixa → Fiado). */
export const RECEIVE_METHODS = ['cash', 'pix', 'credit_card', 'debit_card', 'voucher', 'online', 'marketplace'] as const;

/** Só conclui pedido com forma de pagamento definida e já pago (fiado: pago depois, na baixa). */
export function assertReadyToComplete(o: { number?: number; paymentMethod: PaymentMethod | null; isPaid: boolean }) {
  const which = o.number != null ? ` #${o.number}` : '';
  if (!o.paymentMethod) throw new BadRequestException(`Informe a forma de pagamento do pedido${which} antes de concluir`);
  if (!o.isPaid && o.paymentMethod !== 'tab') throw new BadRequestException(`Marque o pedido${which} como pago antes de concluir`);
}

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
  'o.source',
  'o.serviceFeeCents',
  'o.extraFeeCents',
  'o.waiterId',
  'o.kitchenReadyAt',
] as const;

/** Nome do garçom do pedido (loja que usa garçons). */
const waiterOf = (eb: ExpressionBuilder<DB & { o: DB['orders'] }, 'o'>) =>
  eb.selectFrom('waiters as w').select('w.name').whereRef('w.id', '=', 'o.waiterId').as('waiterName');

/** O cliente pediu para cancelar (pelo atendente de IA) e a loja ainda não respondeu. */
const cancelAskedOf = (eb: ExpressionBuilder<DB & { o: DB['orders'] }, 'o'>) =>
  eb.selectFrom('base87Orders as b').select('b.cancelRequestedAt').whereRef('b.orderId', '=', 'o.id').where('b.cancelAnswer', 'is', null).as('cancelAskedAt');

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
        .select(waiterOf)
        .select(routeStartedOf)
        .select(cancelAskedOf)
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
        .select(waiterOf)
        .select(routeStartedOf)
        .select(cancelAskedOf)
        .select([
          'o.storeId',
          'o.deliveryLocationSource as locationSource',
          'o.paperTabNumber',
          'o.paperTabPhoto',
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
      // pedido do Quero Delivery: o que já foi avisado para a Quero
      const quero = await trx
        .selectFrom('queroOrders')
        .select(['deliveredBy', 'confirmedAt', 'dispatchedAt', 'completedAt', 'cancelledAt', 'syncPending', 'lastError'])
        .where('orderId', '=', id)
        .where('tenantId', '=', user.tenantId)
        .executeTakeFirst();
      // pedido do iFood: etapas avisadas, código de retirada e pedido de cancelamento do cliente
      const ifood = await trx
        .selectFrom('ifoodOrders')
        .select([
          'deliveredBy',
          'pickupCode',
          'phoneNumber',
          'phoneLocalizer',
          'phoneLocalizerUntil',
          'confirmedAt',
          'preparationStartedAt',
          'dispatchedAt',
          'cancelledAt',
          'disputeId',
          'disputeMessage',
          'disputeExpiresAt',
          'disputeAnswered',
          'syncPending',
          'lastError',
        ])
        .where('orderId', '=', id)
        .where('tenantId', '=', user.tenantId)
        .executeTakeFirst();
      // pedido da 99Food: etapas avisadas, códigos e pedido de cancelamento do cliente
      const ninetyNine = await trx
        .selectFrom('ninetyNineOrders')
        .select([
          'nnOrderId',
          'orderIndex',
          'deliveryType',
          'fulfillmentMode',
          'handoverCode',
          'takeawayCode',
          'virtualPhone',
          'phoneLocator',
          'confirmedAt',
          'readyAt',
          'dispatchedAt',
          'deliveredAt',
          'cancelledAt',
          'cancelApplyId',
          'cancelApplyReason',
          'cancelApplyUntil',
          'cancelApplyAnswered',
          'syncPending',
          'lastError',
        ])
        .where('orderId', '=', id)
        .where('tenantId', '=', user.tenantId)
        .executeTakeFirst();
      // pedido feito ou consultado pela Base87: o cliente pediu para cancelar pelo WhatsApp?
      const cancelRequest = await trx
        .selectFrom('base87Orders')
        .select(['cancelRequestedAt', 'cancelReason', 'cancelAnswer'])
        .where('orderId', '=', id)
        .where('cancelRequestedAt', 'is not', null)
        .executeTakeFirst();
      return { ...withItems, history, cancelRequest: cancelRequest ?? null, quero: quero ?? null, ifood: ifood ?? null, ninetyNine: ninetyNine ?? null };
    });
  }

  async setStatus(user: AuthUser, id: string, status: OrderStatus, reason?: string, receive?: { paymentMethod?: PaymentMethod | null }) {
    if (status === 'cancelled') {
      if (user.role === 'kitchen') throw new ForbiddenException('A cozinha não pode cancelar pedidos');
      if (!reason?.trim()) throw new BadRequestException('Informe o motivo do cancelamento');
    }
    await this.database.withTenant(user, async (trx) => {
      // trava a linha para dois atendentes não moverem o mesmo pedido ao mesmo tempo
      const order = await trx
        .selectFrom('orders')
        .select(['status', 'preparingAt', 'dispatchedAt', 'paymentMethod', 'isPaid'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      if (order.status === status) return;
      // "Entreguei" do entregador: recebeu na entrega (com a forma que ele informou, se faltava)
      let paid: { paymentMethod?: PaymentMethod; isPaid?: boolean } = {};
      if (receive && status === 'completed' && order.paymentMethod !== 'tab' && !order.isPaid) {
        const method = order.paymentMethod ?? receive.paymentMethod ?? null;
        if (!method) throw new BadRequestException('Informe como o cliente pagou');
        paid = { paymentMethod: method, isPaid: true };
      }
      if (status === 'completed') assertReadyToComplete({ ...order, ...paid });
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
          ...paid,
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

  async setPaid(user: AuthUser, id: string, isPaid: boolean, paymentMethod?: PaymentMethod) {
    const res = await this.database.withTenant(user, async (trx) => {
      const cur = await trx.selectFrom('orders').select(['paymentMethod', 'status']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!cur) throw new NotFoundException('Pedido não encontrado');
      if (paymentMethod && cur.paymentMethod === 'tab') throw new BadRequestException('Pedido no fiado: dê baixa em Caixa → Fiado');
      if (isPaid && !paymentMethod && !cur.paymentMethod) throw new BadRequestException('Escolha a forma de pagamento');
      if (!isPaid && cur.status === 'completed' && cur.paymentMethod !== 'tab') {
        throw new BadRequestException('Pedido concluído precisa ficar pago. Volte o pedido para Entrega antes de desmarcar.');
      }
      return trx
        .updateTable('orders')
        // fiado marcado como pago direto no pedido: registra a baixa (sem forma definida)
        .set({
          isPaid,
          ...(paymentMethod ? { paymentMethod, changeForCents: paymentMethod === 'cash' ? sql<number | null>`change_for_cents` : null } : {}),
          tabSettledAt: sql<Date | null>`CASE WHEN payment_method = 'tab' THEN ${isPaid ? sql`now()` : sql`NULL`} ELSE tab_settled_at END`,
          tabSettledBy: sql<string | null>`CASE WHEN payment_method = 'tab' THEN ${isPaid ? user.userId : null}::uuid ELSE tab_settled_by END`,
          tabSettledWith: sql<string | null>`CASE WHEN payment_method = 'tab' THEN ${isPaid ? 'other' : null}::text ELSE tab_settled_with END`,
        })
        .where('id', '=', id)
        .executeTakeFirst();
    });
    if (!res.numUpdatedRows) throw new NotFoundException('Pedido não encontrado');
    return this.get(user, id);
  }

  // ------------------------------------------------------ pedido pelo painel

  /** Gestor lança um pedido (balcão, mesa, telefone, WhatsApp ou digitado de outra plataforma). */
  async createManual(user: AuthUser, storeId: string, dto: ManualOrderDto) {
    if (dto.paperTab) await assertModuleEnabled(this.database.db, storeId, 'paperTab');
    const id = await this.database.withTenant(user, async (trx) => {
      const store = await trx
        .selectFrom('stores')
        .select(['id', 'city', 'state', 'deliveryTimeMin', 'deliveryTimeMax', 'pickupTimeMin', 'pickupTimeMax', 'autoPrepareManual', 'useWaiters', 'serviceFeePercent', 'acceptsTab'])
        .where('id', '=', storeId)
        .executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');

      const fields = await this.buildOrderFields(trx, user, storeId, store, dto);
      const { n: number } = await sql<{ n: number }>`SELECT next_order_number(${storeId}) AS n`.execute(trx).then((r) => r.rows[0]);
      // sem escolha no formulário, vale a configuração da loja
      const startPreparing = dto.startPreparing ?? store.autoPrepareManual;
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
          paperTabNumber: dto.paperTab?.number ?? null,
          paperTabPhoto: dto.paperTab?.photo ?? null,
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
        .select(['o.status', 'o.storeId', 'o.channel', 'o.paymentMethod', 'o.tabSettledAt', 's.city', 's.state', 's.useWaiters', 's.serviceFeePercent', 's.acceptsTab'])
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
          // fiado que já teve baixa continua pago; trocou do fiado para outra forma: some a baixa
          ...(dto.paymentMethod === 'tab' && current.tabSettledAt ? { isPaid: true } : {}),
          ...(dto.paymentMethod !== 'tab' && current.paymentMethod === 'tab' ? { tabSettledAt: null, tabSettledBy: null, tabSettledWith: null } : {}),
          // pedido do catálogo continua sendo do catálogo; os demais podem trocar de canal
          channel: current.channel === 'catalog' || current.channel === 'totem' ? current.channel : dto.channel,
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
    store: { city: string; state: string; useWaiters: boolean; serviceFeePercent: string | number | null; acceptsTab: boolean },
    dto: ManualOrderDto,
  ) {
    // preços sempre recalculados pelo cardápio; o gestor pode vender item esgotado ou fora do catálogo
    const pricingData = await loadPricingData(trx, storeId, dto.items);
    let cart: ReturnType<typeof priceCart>;
    try {
      cart = priceCart(dto.items, pricingData, { enforceAvailability: false, enforceSellable: false, allowOpenPrice: true });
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
    if (discountCents > cart.subtotalCents + deliveryFeeCents) throw new BadRequestException('O desconto é maior que o valor do pedido');
    const table = dto.type === 'dine_in' ? dto.tableLabel?.trim() || null : null;

    // taxa de serviço: só em mesa/comanda, na loja que cobra; o atendente tira se o cliente não quiser.
    // Mesa sem número (loja que atende só pelo nome): o painel manda serviceFee: true.
    const feePercent = store.serviceFeePercent == null ? 0 : Number(store.serviceFeePercent);
    const atTable = !!table || (dto.type === 'dine_in' && dto.serviceFee === true);
    const serviceFeeCents =
      atTable && feePercent > 0 && dto.serviceFee !== false ? Math.round(((cart.subtotalCents - Math.min(discountCents, cart.subtotalCents)) * feePercent) / 100) : 0;

    // garçom: loja que usa garçons, pedido consumido no local
    let waiterId: string | null = null;
    if (dto.waiterId && store.useWaiters && dto.type === 'dine_in') {
      const w = await trx.selectFrom('waiters').select('id').where('id', '=', dto.waiterId).where('storeId', '=', storeId).executeTakeFirst();
      if (!w) throw new BadRequestException('Garçom não encontrado nesta loja');
      waiterId = w.id;
    }

    const extraFeeCents = dto.extraFeeCents ?? 0;
    const totalCents = cart.subtotalCents + deliveryFeeCents + serviceFeeCents + extraFeeCents - discountCents;
    if (dto.paymentMethod === 'cash' && dto.changeForCents && dto.changeForCents < totalCents) {
      throw new BadRequestException('O troco deve ser para um valor maior que o total');
    }

    // cliente: com telefone, vira cadastro (reaproveitado nos próximos pedidos)
    const phone = dto.customer.phone?.replace(/\D/g, '') || null;
    const name =
      dto.customer.name?.trim() ||
      (table ? `Mesa ${table}` : dto.type === 'dine_in' ? 'Consumo no balcão' : dto.type === 'pickup' ? 'Retirada no balcão' : '');
    if (!name) throw new BadRequestException('Informe o nome do cliente');
    // fiado: só na loja que vende fiado, sempre com o nome de quem vai pagar depois
    if (dto.paymentMethod === 'tab') {
      if (!store.acceptsTab) throw new BadRequestException('Esta loja não vende fiado (ligue em Lojas → Dados)');
      if (!dto.customer.name?.trim()) throw new BadRequestException('No fiado, informe o nome de quem vai pagar');
    }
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

    const isMarketplace = !['counter', 'phone', 'whatsapp', 'instagram', 'facebook'].includes(dto.channel);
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
        serviceFeeCents,
        extraFeeCents,
        waiterId,
        totalCents,
        paymentMethod: dto.paymentMethod ?? null,
        changeForCents: dto.paymentMethod === 'cash' ? (dto.changeForCents ?? null) : null,
        // pago no app da plataforma ou online: já entra como pago
        // sem forma ainda (o cliente escolhe na hora de pagar): fica a receber
        isPaid: !dto.paymentMethod || dto.paymentMethod === 'tab' ? false : dto.isPaid ?? (dto.paymentMethod === 'marketplace' || dto.paymentMethod === 'online' || (isMarketplace && dto.paymentMethod !== 'cash')),
        notes: dto.notes?.trim() || null,
      },
    };
  }

  /** Confere se a loja existe para este tenant (usado também pelo stream em tempo real). */
  /**
   * Cliente pelo WhatsApp/telefone (Novo pedido): nome, quantos pedidos fez nesta loja (de qualquer canal:
   * catálogo, balcão, WhatsApp, apps), quanto gastou, o último pedido e os últimos endereços de entrega.
   * Telefone com ou sem o 55 do país.
   */
  customerLookup(user: AuthUser, storeId: string, rawPhone: string) {
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 10) throw new BadRequestException('Informe o telefone com DDD');
    const local = digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits;
    const variants = [local, `55${local}`];
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const [customer, stats, recent] = await Promise.all([
        trx.selectFrom('customers').select(['name', 'phone']).where('phone', 'in', variants).executeTakeFirst(),
        trx
          .selectFrom('orders')
          .select((eb) => [
            eb.fn.countAll<string>().filterWhere('status', '<>', 'cancelled').as('orders'),
            eb.fn.countAll<string>().filterWhere('status', '=', 'cancelled').as('cancelled'),
            eb.fn.sum<string>('totalCents').filterWhere('status', '<>', 'cancelled').as('spent'),
            eb.fn.max('placedAt').as('lastAt'),
          ])
          .where('storeId', '=', storeId)
          .where('customerPhone', 'in', variants)
          .executeTakeFirstOrThrow(),
        trx
          .selectFrom('orders')
          .select(['customerName', 'deliveryAddress', 'placedAt'])
          .where('storeId', '=', storeId)
          .where('customerPhone', 'in', variants)
          .orderBy('placedAt', 'desc')
          .limit(30)
          .execute(),
      ]);
      // últimos endereços de entrega, sem repetir (mesma rua, número e complemento)
      const addresses: Record<string, string | null>[] = [];
      const seen = new Set<string>();
      for (const o of recent) {
        const a = o.deliveryAddress as Record<string, string | null> | null;
        if (!a?.street) continue;
        const k = [a.street, a.number, a.complement].map((v) => (v ?? '').trim().toLowerCase()).join('|');
        if (seen.has(k)) continue;
        seen.add(k);
        addresses.push({
          zipCode: a.zipCode ?? null,
          street: a.street,
          number: a.number ?? '',
          complement: a.complement ?? null,
          reference: a.reference ?? null,
          neighborhood: a.neighborhood ?? '',
        });
        if (addresses.length === 3) break;
      }
      const name = recent[0]?.customerName ?? customer?.name ?? null;
      return {
        found: !!(customer || recent.length),
        name,
        ordersCount: Number(stats.orders),
        cancelledCount: Number(stats.cancelled),
        totalSpentCents: Number(stats.spent ?? 0),
        lastOrderAt: stats.lastAt,
        addresses,
      };
    });
  }

  /**
   * Clientes pelo nome (Novo pedido): quem já pediu nesta loja com parte do nome digitado, sem acentos.
   * Um por telefone, com o nome do último pedido, quantos pedidos e a data do último. Até 8, mais recentes primeiro.
   */
  customerSearch(user: AuthUser, storeId: string, rawName: string) {
    const words = rawName.trim().split(/\s+/).filter((w) => w.length > 0).slice(0, 5);
    if (words.join('').length < 2) throw new BadRequestException('Digite ao menos 2 letras do nome');
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      let q = trx
        .selectFrom('orders')
        .select((eb) => [
          'customerPhone',
          sql<string>`(array_agg(customer_name ORDER BY placed_at DESC))[1]`.as('name'),
          eb.fn.countAll<string>().filterWhere('status', '<>', 'cancelled').as('orders'),
          eb.fn.max('placedAt').as('lastAt'),
        ])
        .where('storeId', '=', storeId)
        .where('customerPhone', 'is not', null)
        .where('customerPhone', '<>', '');
      for (const w of words) {
        const like = `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        q = q.where(sql<boolean>`search_norm(customer_name) LIKE search_norm(${like})`);
      }
      const rows = await q.groupBy('customerPhone').orderBy(sql`max(placed_at)`, 'desc').limit(8).execute();
      return rows.map((r) => ({
        phone: r.customerPhone as string,
        name: r.name,
        ordersCount: Number(r.orders),
        lastOrderAt: r.lastAt,
      }));
    });
  }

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
      .select(['id', 'orderId', 'productId', 'pizza', 'name', 'quantity', 'soldByWeight', 'unitPriceCents', 'totalCents', 'notes'])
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
