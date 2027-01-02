import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql, type ExpressionBuilder } from 'kysely';
import { activePoints, applyReward, pointsBalance, storeRewards } from '../points/points';
import type { AuthUser } from '../common/auth-user';
import { brl } from '../common/money';
import { assertModuleEnabled } from '../common/integration-access';
import { customerByPhone, saveCustomer, saveCustomerName, tabCustomer, houseNumber } from '../common/customers';
import { assertNoTabPayment, assertTabLimit, chargePaidCents, tabPaidCents } from '../tabs/tab-account';
import { DatabaseService, Trx } from '../db/database.service';
import type { DB, OrderStatus, PaymentMethod } from '../db/types';
import { CartError, priceCart } from '../catalog/pricing';
import { loadPricingData } from '../catalog/pricing-data';
import { AddItemsDto, CorrectOrderDto, ManualOrderDto, OpenTableDto } from './manual-order.dto';
import { insertOrderItems } from './order-items';
import { creditLaunches, launchesBefore } from './item-launches';
import { kitchenPending } from './kitchen-pending';
import { needsPreparation, preparedBefore, requeueAdded } from './kitchen-added';
import { assertCounterMove, assertOnlyAdded, counterEdit, counterNewOrder, isCounter, launchedItems } from './counter-role';
import { assertTableLabel, hasItems, lockTables, NO_ITEMS_REASON, startFirstRound } from './open-table';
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

/** Formas que dá para escolher na hora de receber (fiado tem baixa própria, em Clientes e fiado). */
export const RECEIVE_METHODS = ['cash', 'pix', 'credit_card', 'debit_card', 'voucher', 'online', 'marketplace'] as const;

export interface PaymentPart {
  id?: string;
  method: PaymentMethod;
  cents: number;
  /** quem pagou esta parte (opcional) */
  name?: string;
  at?: string;
}
/** O que já entrou de um pedido ainda a receber. */
const partsOf = (o: { paymentParts: unknown }) => (o.paymentParts ?? []) as PaymentPart[];
const sumParts = (parts: { cents: number }[]) => parts.reduce((n, p) => n + p.cents, 0);
const HAS_PARTS = 'Já entrou uma parte do pagamento deste pedido. Tire o que foi recebido antes.';

/** Só conclui pedido com forma de pagamento definida e já pago (fiado: pago depois, na baixa). */
export function assertReadyToComplete(o: { number?: number; paymentMethod: PaymentMethod | null; isPaid: boolean }) {
  const which = o.number != null ? ` #${o.number}` : '';
  if (!o.paymentMethod) throw new BadRequestException(`Informe a forma de pagamento do pedido${which} antes de concluir`);
  if (!o.isPaid && o.paymentMethod !== 'tab') throw new BadRequestException(`Marque o pedido${which} como pago antes de concluir`);
}

/** Pedido concluído de um caixa já fechado: mudar recalcula o caixa, então é com o gerente. */
async function assertMayTouchClosedCash(trx: Trx, user: AuthUser, order: { storeId: string; placedAt: Date }) {
  if (user.role === 'owner' || user.role === 'manager') return;
  const closed = await trx.selectFrom('cashRegisters').select('id').where('storeId', '=', order.storeId).where('closedAt', '>', order.placedAt).limit(1).executeTakeFirst();
  if (closed) throw new ForbiddenException('O caixa deste pedido já foi fechado. Peça a um gerente para alterar.');
}

const withReason = (trx: Trx, reason: string) => sql`SELECT set_config('app.change_reason', ${reason.trim()}, true)`.execute(trx);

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
  'o.people',
  'o.billRequestedAt',
  'o.subtotalCents',
  'o.deliveryFeeCents',
  'o.discountCents',
  'o.couponCode',
  'o.totalCents',
  'o.paymentMethod',
  'o.paymentBrand',
  'o.paymentParts',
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
  'o.pointsUsed',
  'o.pointsReward',
  'o.source',
  'o.serviceFeeCents',
  'o.extraFeeCents',
  'o.waiterId',
  'o.kitchenReadyAt',
] as const;

/** Nome do garçom do pedido (loja que usa garçons). */
const waiterOf = (eb: ExpressionBuilder<DB & { o: DB['orders'] }, 'o'>) =>
  eb.selectFrom('waiters as w').select('w.name').whereRef('w.id', '=', 'o.waiterId').as('waiterName');

/** O mesmo número com ou sem o 55 do país e com ou sem o 9 (contas antigas do WhatsApp não têm o 9). */
export function phoneVariants(digits: string) {
  const local = digits.length > 11 && digits.startsWith('55') ? digits.slice(2) : digits;
  const all = [local];
  if (local.length === 11 && /[6-9]/.test(local[3])) all.push(local.slice(0, 2) + local.slice(3));
  if (local.length === 10 && /[6-9]/.test(local[2])) all.push(`${local.slice(0, 2)}9${local.slice(2)}`);
  return all.flatMap((n) => [n, `55${n}`]);
}

/** O cliente pediu para cancelar (pelo atendente de IA) e a loja ainda não respondeu. */
const cancelAskedOf = (eb: ExpressionBuilder<DB & { o: DB['orders'] }, 'o'>) =>
  eb.selectFrom('base87Orders as b').select('b.cancelRequestedAt').whereRef('b.orderId', '=', 'o.id').where('b.cancelAnswer', 'is', null).as('cancelAskedAt');

/** Tirou o desconto: o pedido deixa de usar pontos e eles voltam para o cliente. */
const NO_POINTS = { pointsUsed: 0, pointsReward: null, pointsRewardKind: null };

/** Os pontos são de quem fez o pedido: sem o desconto eles voltam para a pessoa; com ele, o cliente não muda. */
function assertPointsOwner(before: { pointsUsed: number; discountCents: number; customerId: string | null }, after: { customerId: string | null; discountCents: number }) {
  if (before.pointsUsed && before.discountCents && after.discountCents && after.customerId !== before.customerId) {
    throw new BadRequestException('Este pedido usou pontos do cliente. Para trocar o cliente, tire o desconto antes (os pontos voltam para ele).');
  }
}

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
      const pending = await kitchenPending(trx, this.database.db, storeId, orders);
      return this.withItems(trx, orders.map((o) => ({ ...o, kitchenPending: pending.has(o.id) })));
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
          // veio pela integração: itens e valores são os da plataforma
          sql<boolean>`o.external_id IS NOT NULL`.as('fromPlatform'),
          'o.tabSettledAt',
          'o.customerId',
          tabPaidCents.as('tabPaidCents'),
          sql<number | null>`ST_Y(o.delivery_location::geometry)`.as('deliveryLat'),
          sql<number | null>`ST_X(o.delivery_location::geometry)`.as('deliveryLng'),
        ])
        .where('o.id', '=', id)
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      const pending = await kitchenPending(trx, this.database.db, order.storeId, [order]);
      const [withItems] = await this.withItems(trx, [{ ...order, kitchenPending: pending.has(order.id) }]);
      const history = await trx
        .selectFrom('orderStatusHistory as h')
        .leftJoin('users as u', 'u.id', 'h.changedBy')
        .select(['h.fromStatus', 'h.toStatus', 'h.reason', 'h.createdAt', 'u.name as changedByName'])
        .where('h.orderId', '=', id)
        .orderBy('h.id')
        .execute();
      // alterações depois de concluído/cancelado ou com o caixa já fechado
      const changes = await trx
        .selectFrom('orderChanges as c')
        .leftJoin('users as u', 'u.id', 'c.changedBy')
        .select(['c.reason', 'c.before', 'c.after', 'c.createdAt', 'u.name as changedByName'])
        .where('c.orderId', '=', id)
        .orderBy('c.id')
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
      return { ...withItems, history, changes, cancelRequest: cancelRequest ?? null, quero: quero ?? null, ifood: ifood ?? null, ninetyNine: ninetyNine ?? null };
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
        .select(['status', 'type', 'preparingAt', 'dispatchedAt', 'paymentMethod', 'isPaid', 'storeId', 'placedAt'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      if (order.status === status) return;
      if (isCounter(user)) assertCounterMove(order, status);
      if (status !== 'cancelled' && order.type === 'dine_in' && !(await hasItems(trx, id))) {
        throw new BadRequestException('Esta mesa ainda não tem itens. Lance os itens ou use Liberar mesa.');
      }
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
      if (order.status === 'completed') await assertMayTouchClosedCash(trx, user, order);
      if (status === 'cancelled' && order.paymentMethod === 'tab') await assertNoTabPayment(trx, id);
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

  /** Reserva o pedido de avaliação deste pedido. null = não pedir (desligado, já pedido, já avaliado ou concluído tarde). */
  async askReview(user: AuthUser, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const brand = await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .innerJoin('tenants as t', 't.id', 'o.tenantId')
        .leftJoin('orderReviews as r', 'r.orderId', 'o.id')
        .select(['t.slug', 't.customDomain'])
        .where('o.id', '=', id)
        .where('s.askReview', '=', true)
        .where('o.status', '=', 'completed')
        .where('o.channel', 'not in', ['ifood', 'ninety_nine_food', 'quero', 'rappi', 'aiqfome'])
        .where('r.orderId', 'is', null)
        // concluído agora há pouco, e não horas depois de o cliente ter recebido
        .where(sql<boolean>`o.completed_at > now() - interval '2 hours' AND greatest(o.placed_at, o.scheduled_for) > o.completed_at - interval '6 hours'`)
        .executeTakeFirst();
      if (!brand) return { brand: null };
      const mine = await trx
        .insertInto('orderReviewAsks')
        .values({ orderId: id, tenantId: user.tenantId })
        .onConflict((oc) => oc.column('orderId').doNothing())
        .returning('orderId')
        .executeTakeFirst();
      return { brand: mine ? brand : null };
    });
  }

  /** Troca a mesa/comanda de uma conta aberta. Número com outra conta aberta é recusado (ficariam duas iguais). */
  async changeTable(user: AuthUser, id: string, rawLabel: string) {
    const label = rawLabel.trim().replace(/^0+(?=\d+$)/, ''); // "000012" do código de barras é a comanda 12
    if (!label) throw new BadRequestException('Informe a nova mesa ou comanda');
    assertTableLabel(label);
    await this.database.withTenant(user, async (trx) => {
      const o = await trx.selectFrom('orders').select(['storeId', 'type', 'status', 'tableLabel', 'customerName']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.type !== 'dine_in') throw new BadRequestException('Só pedido consumido no local tem mesa ou comanda');
      if (o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException('Este pedido já foi encerrado');
      // duas trocas para o mesmo número ao mesmo tempo: uma espera a outra
      await lockTables(trx, o.storeId);
      const busy = await trx
        .selectFrom('orders')
        .select('number')
        .where('storeId', '=', o.storeId)
        .where('id', '<>', id)
        .where('type', '=', 'dine_in')
        .where('status', 'in', ['placed', 'preparing', 'dispatch'])
        .where(sql<boolean>`lower(regexp_replace(trim(table_label), '^0+(?=[0-9]+$)', '')) = ${label.toLowerCase()}`)
        .executeTakeFirst();
      if (busy) throw new ConflictException(`A mesa/comanda ${label} já está em uso no pedido #${busy.number}. Escolha outra.`);
      // sem nome de cliente, o pedido se chama pela mesa
      const named = o.customerName !== (o.tableLabel ? `Mesa ${o.tableLabel}` : 'Consumo no balcão');
      await trx.updateTable('orders').set({ tableLabel: label, ...(named ? {} : { customerName: `Mesa ${label}` }) }).where('id', '=', id).execute();
    });
    return this.get(user, id);
  }

  /** Quantas pessoas estão na mesa (para dividir a conta). */
  async setPeople(user: AuthUser, id: string, people: number | null) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx.selectFrom('orders').select(['type', 'status']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.type !== 'dine_in') throw new BadRequestException('Só pedido consumido no local tem pessoas na mesa');
      if (o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException('Este pedido já foi encerrado');
      await trx.updateTable('orders').set({ people }).where('id', '=', id).execute();
    });
    return this.get(user, id);
  }

  /** O cliente da mesa pediu a conta (ou desistiu). Repetir o pedido não avisa o caixa de novo. */
  async requestBill(user: AuthUser, id: string, requested: boolean) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx.selectFrom('orders').select(['type', 'status', 'isPaid', 'paymentMethod', 'billRequestedAt']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.type !== 'dine_in') throw new BadRequestException('Só conta de mesa ou comanda pode ser pedida');
      if (o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException('Esta conta já foi encerrada');
      if (requested && (o.isPaid || o.paymentMethod === 'tab')) throw new BadRequestException('Esta conta já foi paga ou está no fiado');
      if (requested === !!o.billRequestedAt) return;
      await trx.updateTable('orders').set({ billRequestedAt: requested ? new Date() : null }).where('id', '=', id).execute();
    });
    return this.get(user, id);
  }

  /** Na hora de receber, o cliente pediu para pagar depois: o pedido vai para a conta dele. */
  async putOnTab(user: AuthUser, id: string, dto: { customerId?: string; courierId?: string; name: string }) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .select(['o.storeId', 'o.placedAt', 'o.status', 'o.type', 'o.isPaid', 'o.paymentMethod', 'o.totalCents', 'o.customerId', 'o.discountCents', 'o.pointsUsed', 'o.customerName', 'o.customerPhone', 'o.paymentParts', 's.acceptsTab'])
        .where('o.id', '=', id)
        .forUpdate('o')
        .executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (!o.acceptsTab) throw new BadRequestException('Esta loja não vende fiado (ligue em Lojas → Dados)');
      if (o.paymentMethod === 'tab') throw new BadRequestException('Este pedido já está no fiado');
      if (o.status === 'cancelled') throw new BadRequestException('Pedido cancelado não pode ir para o fiado');
      if (!o.isPaid && o.paymentParts) throw new BadRequestException(HAS_PARTS);
      if (o.isPaid) throw new BadRequestException('Este pedido já foi pago. Para trocar a forma de pagamento, use Corrigir dados.');
      // finalizado sozinho sem receber: ainda dá para pôr na conta de alguém
      if (o.status === 'completed') await assertMayTouchClosedCash(trx, user, o);
      const name = dto.name.trim();
      if (!name) throw new BadRequestException('No fiado, informe o nome de quem vai pagar');
      // mesmo nome do pedido: a conta é a do telefone dele
      const phone = !dto.customerId && !dto.courierId && name === o.customerName ? (o.customerPhone?.replace(/\D/g, '') || null) : null;
      const customerId = await tabCustomer(trx, user.tenantId, { id: dto.customerId, courierId: dto.courierId, name, phone });
      assertPointsOwner(o, { customerId, discountCents: o.discountCents });
      await assertTabLimit(trx, customerId, o.totalCents, id);
      await trx
        .updateTable('orders')
        .set({
          paymentMethod: 'tab',
          isPaid: false,
          changeForCents: null,
          customerId,
          // na entrega fica o nome de quem recebe; nos outros, o de quem deve (antes podia ser só "Mesa 5")
          ...(o.type === 'delivery' ? {} : { customerName: name }),
        })
        .where('id', '=', id)
        .execute();
    });
    return this.get(user, id);
  }

  /** parts: pago em mais de uma forma; a soma precisa dar o que falta. O banco junta com o que já tinha sido recebido (0073). */
  async setPaid(user: AuthUser, id: string, isPaid: boolean, paymentMethod?: PaymentMethod, parts?: { method: PaymentMethod; cents: number }[]) {
    if (parts && !isPaid) throw new BadRequestException('As partes valem só para pedido pago');
    const res = await this.database.withTenant(user, async (trx) => {
      const cur = await trx.selectFrom('orders').select(['paymentMethod', 'status', 'storeId', 'placedAt', 'totalCents', 'paymentParts', 'isPaid']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!cur) throw new NotFoundException('Pedido não encontrado');
      // fiado tem conta própria: o dinheiro entra no caixa do dia em que a pessoa paga
      if (cur.paymentMethod === 'tab') throw new BadRequestException('Pedido no fiado: receba ou estorne em Clientes e fiado');
      const received = cur.isPaid ? [] : partsOf(cur);
      const left = cur.totalCents - sumParts(received);
      if (isPaid && !parts && !paymentMethod && !cur.paymentMethod && left > 0) throw new BadRequestException('Escolha a forma de pagamento');
      if (!isPaid && cur.status === 'completed') {
        throw new BadRequestException('Pedido concluído precisa ficar pago. Volte o pedido para Entrega antes de desmarcar.');
      }
      if (cur.status === 'cancelled' && parts) throw new BadRequestException('Este pedido foi cancelado');
      // o total pode ter mudado em outra tela enquanto a pessoa dividia
      const all = parts && [...received, ...parts.map(({ method, cents }) => ({ method, cents }))];
      if (all) paymentMethod = all.reduce((a, b) => (b.cents > a.cents ? b : a)).method;
      const sum = parts && sumParts(parts);
      if (sum !== undefined && sum !== left) throw new BadRequestException(`As partes somam ${brl(sum)}, mas faltam ${brl(left)}`);
      if (cur.status === 'completed' && paymentMethod && (parts || cur.paymentParts || paymentMethod !== cur.paymentMethod)) await assertMayTouchClosedCash(trx, user, cur);
      return trx
        .updateTable('orders')
        .set({ isPaid, ...(paymentMethod ? { paymentMethod, changeForCents: paymentMethod === 'cash' && !parts ? sql<number | null>`change_for_cents` : null, ...(all ? { paymentParts: JSON.stringify(all) } : cur.isPaid ? { paymentParts: null } : {}) } : {}) })
        .where('id', '=', id)
        .executeTakeFirst();
    });
    if (!res.numUpdatedRows) throw new NotFoundException('Pedido não encontrado');
    return this.get(user, id);
  }

  /**
   * Alguém da mesa pagou a sua parte e a conta continua aberta para os outros.
   * Quando as partes chegam ao total, o pedido fica pago.
   */
  async addPart(user: AuthUser, id: string, dto: { method: PaymentMethod; cents: number; name?: string }) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx.selectFrom('orders').select(['status', 'type', 'externalId', 'isPaid', 'paymentMethod', 'paymentParts', 'totalCents']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException('Este pedido já foi encerrado');
      if (o.type === 'delivery' || o.externalId) throw new BadRequestException('Receber por partes vale para mesa, comanda, balcão e retirada');
      if (o.paymentMethod === 'tab') throw new BadRequestException('Pedido no fiado: receba em Clientes e fiado');
      if (o.isPaid) throw new BadRequestException('Este pedido já está pago');
      const parts = partsOf(o);
      const left = o.totalCents - sumParts(parts);
      if (dto.cents > left) throw new BadRequestException(`Faltam só ${brl(left)} nesta conta`);
      if (parts.length >= 30) throw new BadRequestException('Esta conta já tem 30 pagamentos');
      const part: PaymentPart = { id: randomUUID().slice(0, 8), method: dto.method, cents: dto.cents, ...(dto.name?.trim() ? { name: dto.name.trim() } : {}), at: new Date().toISOString() };
      await trx.updateTable('orders').set({ paymentParts: JSON.stringify([...parts, part]) }).where('id', '=', id).execute();
      // foi a última parte: em separado, para o banco escolher a forma principal
      if (dto.cents === left) await trx.updateTable('orders').set({ isPaid: true, changeForCents: null }).where('id', '=', id).execute();
    });
    return this.get(user, id);
  }

  /** Parte lançada errada, com a conta ainda aberta. */
  async removePart(user: AuthUser, id: string, partId: string) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx.selectFrom('orders').select(['status', 'isPaid', 'paymentParts']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.isPaid || o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException('Este pedido já foi fechado: desmarque o pago ou use Corrigir dados');
      const parts = partsOf(o);
      const rest = parts.filter((p) => p.id !== partId);
      if (rest.length === parts.length) throw new NotFoundException('Este pagamento já foi tirado');
      await trx.updateTable('orders').set({ paymentParts: rest.length ? JSON.stringify(rest) : null }).where('id', '=', id).execute();
    });
    return this.get(user, id);
  }

  // ------------------------------------------------------ pedido pelo painel

  /** O cliente sentou: abre a conta da mesa sem itens, para a comanda sair com o QR antes do primeiro pedido. */
  async openTable(user: AuthUser, storeId: string, dto: OpenTableDto) {
    const label = dto.tableLabel.trim().replace(/^0+(?=\d+$)/, '');
    if (!label) throw new BadRequestException('Informe a mesa ou comanda');
    assertTableLabel(label);
    const id = await this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select(['id', 'useWaiters']).where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      await lockTables(trx, storeId);
      const busy = await trx
        .selectFrom('orders')
        .select('number')
        .where('storeId', '=', storeId)
        .where('type', '=', 'dine_in')
        .where('status', 'in', ['placed', 'preparing', 'dispatch'])
        // conta já paga ou no fiado não segura a mesa: o próximo cliente pode sentar
        .where('isPaid', '=', false)
        .where((eb) => eb.or([eb('paymentMethod', 'is', null), eb('paymentMethod', '<>', 'tab')]))
        .where(sql<boolean>`lower(regexp_replace(trim(table_label), '^0+(?=[0-9]+$)', '')) = ${label.toLowerCase()}`)
        .executeTakeFirst();
      if (busy) throw new ConflictException(`A mesa/comanda ${label} já está aberta no pedido #${busy.number}.`);
      let waiterId: string | null = null;
      if (dto.waiterId && store.useWaiters) {
        const w = await trx.selectFrom('waiters').select('id').where('id', '=', dto.waiterId).where('storeId', '=', storeId).where('isActive', '=', true).executeTakeFirst();
        waiterId = w?.id ?? null;
      }
      const { n: number } = await sql<{ n: number }>`SELECT next_order_number(${storeId}) AS n`.execute(trx).then((r) => r.rows[0]);
      const order = await trx
        .insertInto('orders')
        .values({
          tenantId: user.tenantId,
          storeId,
          number,
          channel: 'counter',
          type: 'dine_in',
          status: 'dispatch',
          dispatchedAt: new Date(),
          customerName: `Mesa ${label}`,
          tableLabel: label,
          people: dto.people ?? null,
          waiterId,
          subtotalCents: 0,
          totalCents: 0,
          isPaid: false,
          createdBy: user.userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return order.id;
    });
    return this.get(user, id);
  }

  /** Mesa aberta por engano ou cliente que saiu sem pedir: só vale para conta sem nenhum item. */
  async freeTable(user: AuthUser, id: string) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx.selectFrom('orders').select(['status', 'type']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.status === 'completed' || o.status === 'cancelled') return;
      if (o.type !== 'dine_in' || (await hasItems(trx, id))) throw new BadRequestException('Esta conta já tem itens: feche a conta ou peça ao caixa para cancelar');
      await trx.updateTable('orders').set({ status: 'cancelled', cancelReason: NO_ITEMS_REASON }).where('id', '=', id).execute();
    });
    return this.get(user, id);
  }

  /** Gestor lança um pedido (balcão, mesa, telefone, WhatsApp ou digitado de outra plataforma). */
  async createManual(user: AuthUser, storeId: string, dto: ManualOrderDto) {
    if (isCounter(user)) dto = counterNewOrder(dto);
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
      // mesa só com itens sem preparo (almoço do self-service, refrigerante): já está servida
      if (dto.type === 'dine_in' && !(await needsPreparation(trx, order.id))) {
        await trx.updateTable('orders').set({ status: 'dispatch', preparingAt: null, dispatchedAt: new Date(now) }).where('id', '=', order.id).execute();
      }
      await creditLaunches(trx, order.id, user);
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
        .select(['o.status', 'o.storeId', 'o.channel', 'o.paymentMethod', 'o.totalCents', 'o.customerId', 'o.customerName', 'o.customerPhone', 'o.tabSettledAt', 'o.pointsUsed', 'o.discountCents', 'o.type', 'o.isPaid', 'o.paymentParts', 'o.externalId', 'o.externalDisplayId', 'o.extraFeeCents', 'o.serviceFeeCents', 'o.kitchenDone', 'o.kitchenReadyAt', 's.city', 's.state', 's.useWaiters', 's.serviceFeePercent', 's.acceptsTab', 's.autoPrepareManual', 's.pickupTimeMin', 's.pickupTimeMax'])
        .where('o.id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!current) throw new NotFoundException('Pedido não encontrado');
      if (current.status === 'completed' || current.status === 'cancelled') {
        throw new BadRequestException('Pedidos concluídos ou cancelados não podem ser alterados');
      }
      const counter = isCounter(user);
      const empty = current.type === 'dine_in' && !(await hasItems(trx, id));
      // mesa aberta sem itens: a taxa de serviço ainda não foi combinada, vale o padrão da loja
      if (counter) dto = { ...counterEdit(current, dto), ...(empty ? { serviceFee: undefined } : {}) };
      // mesma pessoa no pedido: a conta continua com o mesmo cadastro
      if (current.customerId && !dto.customer.id && !dto.customer.courierId && dto.customer.name?.trim() === current.customerName && (dto.customer.phone?.replace(/\D/g, '') || null) === current.customerPhone) {
        dto.customer.id = current.customerId;
      }
      if (dto.pointsRewardId && current.pointsUsed && current.discountCents) throw new BadRequestException('Este pedido já usou pontos');
      const fields = await this.buildOrderFields(trx, user, current.storeId, current, dto, id);
      assertPointsOwner(current, fields.values);
      const received = current.isPaid ? 0 : sumParts(partsOf(current));
      if (received) {
        if (dto.type === 'delivery' || dto.paymentMethod === 'tab') throw new BadRequestException(HAS_PARTS);
        if (fields.values.totalCents < received) throw new BadRequestException(`Já foram recebidos ${brl(received)} deste pedido: o total não pode ficar menor que isso`);
      }
      if (current.paymentMethod === 'tab' && (dto.paymentMethod !== 'tab' || fields.values.totalCents !== current.totalCents || fields.values.customerId !== current.customerId)) {
        await assertNoTabPayment(trx, id);
      }
      await trx
        .updateTable('orders')
        .set({
          ...fields.values,
          ...(current.pointsUsed && !fields.values.discountCents ? NO_POINTS : {}),
          // fiado que já teve baixa continua pago; trocou do fiado para outra forma: some a baixa
          ...(dto.paymentMethod === 'tab' && current.tabSettledAt ? { isPaid: true } : {}),
          ...(dto.paymentMethod !== 'tab' && current.paymentMethod === 'tab' ? { tabSettledAt: null, tabSettledBy: null, tabSettledWith: null } : {}),
          // pedido do catálogo continua sendo do catálogo; os demais podem trocar de canal
          channel: counter || current.channel === 'catalog' || current.channel === 'totem' ? current.channel : dto.channel,
        })
        .where('id', '=', id)
        .execute();
      if (dto.type !== 'delivery') await removeFromRoute(trx, id);
      // a taxa de entrega pode ter mudado: atualiza o valor do entregador (se ainda não foi pago)
      else await refreshPendingCourierFees(trx, { orderId: id });
      const prepared = await preparedBefore(trx, id, current);
      const launches = await launchesBefore(trx, id);
      const launched = counter ? await launchedItems(trx, id) : null;
      await trx.deleteFrom('orderItems').where('orderId', '=', id).execute(); // opções caem junto (cascade)
      await insertOrderItems(trx, user.tenantId, id, fields.items);
      if (launched) await assertOnlyAdded(trx, id, launched);
      await creditLaunches(trx, id, user, launches);
      if (empty) await startFirstRound(trx, id, current);
      await requeueAdded(trx, id, { ...current, type: dto.type }, prepared);
    });
    return this.get(user, id);
  }

  /**
   * Soma itens numa conta aberta do salão. O que já estava não é regravado nem recalculado: dois garçons
   * lançando na mesma mesa ao mesmo tempo não apagam o item um do outro.
   */
  async addItems(user: AuthUser, id: string, dto: AddItemsDto) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .select(['o.status', 'o.type', 'o.storeId', 'o.externalId', 'o.isPaid', 'o.paymentMethod', 'o.waiterId', 'o.subtotalCents', 'o.discountCents', 'o.serviceFeeCents', 'o.totalCents', 'o.kitchenDone', 'o.kitchenReadyAt', 's.useWaiters', 's.serviceFeePercent', 's.autoPrepareManual', 's.pickupTimeMin', 's.pickupTimeMax'])
        .where('o.id', '=', id)
        .forUpdate('o')
        .executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException('Esta conta já foi encerrada. Abra a mesa de novo.');
      if (o.type !== 'dine_in' || o.externalId) throw new BadRequestException('Só dá para somar itens em conta de mesa ou comanda');
      if (o.isPaid || o.paymentMethod === 'tab') throw new BadRequestException('Esta conta já foi paga ou está no fiado. Abra um pedido novo na mesa.');

      const pricingData = await loadPricingData(trx, o.storeId, dto.items);
      let cart: ReturnType<typeof priceCart>;
      try {
        cart = priceCart(dto.items, pricingData, { enforceAvailability: false, enforceSellable: false, allowOpenPrice: true, allowExactWeight: true });
      } catch (e) {
        if (e instanceof CartError) throw new UnprocessableEntityException({ message: e.message, itemIndex: e.itemIndex });
        throw e;
      }
      let waiterId = o.waiterId;
      if (!waiterId && dto.waiterId && o.useWaiters) {
        const w = await trx.selectFrom('waiters').select('id').where('id', '=', dto.waiterId).where('storeId', '=', o.storeId).where('isActive', '=', true).executeTakeFirst();
        waiterId = w?.id ?? null;
      }
      const subtotalCents = o.subtotalCents + cart.subtotalCents;
      // conta que cobra a taxa continua cobrando, sobre o novo valor; quem não quis pagar continua sem
      const percent = o.serviceFeePercent == null ? 0 : Number(o.serviceFeePercent);
      const empty = !(await hasItems(trx, id)); // primeiros itens da mesa: vale o padrão da loja
      const serviceFeeCents = (o.serviceFeeCents > 0 || empty) && percent > 0 ? Math.round(((subtotalCents - Math.min(o.discountCents, subtotalCents)) * percent) / 100) : o.serviceFeeCents;

      const prepared = await preparedBefore(trx, id, o);
      const launches = await launchesBefore(trx, id);
      // pediu mais alguma coisa: a conta de antes já não vale
      await trx
        .updateTable('orders')
        .set({ subtotalCents, serviceFeeCents, totalCents: o.totalCents + cart.subtotalCents + serviceFeeCents - o.serviceFeeCents, waiterId, billRequestedAt: null })
        .where('id', '=', id)
        .execute();
      await insertOrderItems(trx, user.tenantId, id, cart.items);
      await creditLaunches(trx, id, user, launches);
      if (empty) await startFirstRound(trx, id, o);
      else await requeueAdded(trx, id, o, prepared);
    });
    return this.get(user, id);
  }

  /** Valida e calcula tudo que é comum entre criar e editar. */
  /**
   * Corrige dados de um pedido concluído. Os itens ficam como foram vendidos (o cardápio pode ter mudado de preço);
   * para trocar itens, reabrir e editar. O registro da mudança é feito pelo banco (order_changes).
   */
  async correct(user: AuthUser, id: string, dto: CorrectOrderDto) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .select([
          'o.status', 'o.type', 'o.externalId', 'o.customerId', 'o.customerName', 'o.customerPhone', 'o.paymentMethod', 'o.paymentParts', 'o.isPaid', 'o.tabSettledAt', 'o.notes',
          'o.subtotalCents', 'o.deliveryFeeCents', 'o.serviceFeeCents', 'o.extraFeeCents', 'o.discountCents', 'o.totalCents', 'o.pointsUsed', 's.acceptsTab',
        ])
        .where('o.id', '=', id)
        .forUpdate('o')
        .executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.status === 'cancelled') throw new BadRequestException('Pedido cancelado: reabra para corrigir');
      if (o.status !== 'completed') throw new BadRequestException('Pedido em andamento: use Editar');

      const deliveryFeeCents = dto.deliveryFeeCents ?? o.deliveryFeeCents;
      const discountCents = dto.discountCents ?? o.discountCents;
      const extraFeeCents = dto.extraFeeCents ?? o.extraFeeCents;
      if (deliveryFeeCents !== o.deliveryFeeCents && o.type !== 'delivery') throw new BadRequestException('Só pedido de entrega tem taxa de entrega');
      const moneyChanged = deliveryFeeCents !== o.deliveryFeeCents || discountCents !== o.discountCents || extraFeeCents !== o.extraFeeCents;
      if (moneyChanged && o.externalId) throw new BadRequestException('Os valores deste pedido são os da plataforma e não podem ser alterados aqui');
      if (discountCents > o.subtotalCents + deliveryFeeCents) throw new BadRequestException('O desconto é maior que o valor do pedido');
      // a diferença vai sobre o total gravado: pedido de plataforma pode ter outras parcelas nele
      const totalCents = o.totalCents + (deliveryFeeCents - o.deliveryFeeCents) + (extraFeeCents - o.extraFeeCents) - (discountCents - o.discountCents);
      if (totalCents < 0) throw new BadRequestException('O total não pode ficar negativo');

      const method = dto.paymentMethod ?? o.paymentMethod;
      const methodChanged = method !== o.paymentMethod;
      if (!o.isPaid && o.paymentParts && method === 'tab') throw new BadRequestException(HAS_PARTS);
      if (!o.isPaid && totalCents < sumParts(partsOf(o))) throw new BadRequestException('O total não pode ficar menor que o valor já recebido');
      const name = dto.customerName !== undefined ? dto.customerName.trim() : o.customerName;
      if (!name) throw new BadRequestException('Informe o nome do cliente');
      if (methodChanged && method === 'tab' && !o.acceptsTab) throw new BadRequestException('Esta loja não vende fiado (ligue em Lojas → Dados)');

      const phone = dto.customerPhone !== undefined ? dto.customerPhone.replace(/\D/g, '') || null : o.customerPhone;
      let customerId = o.customerId;
      if (phone !== o.customerPhone || (!phone && name !== o.customerName)) {
        customerId = phone ? await saveCustomer(trx, user.tenantId, name, phone) : await saveCustomerName(trx, user.tenantId, name);
      }
      // fiado: a conta é sempre de alguém; mudar o nome ou o telefone passa a dívida para a outra pessoa
      if (method === 'tab' && (methodChanged || !customerId || name !== o.customerName || phone !== o.customerPhone)) {
        customerId = await tabCustomer(trx, user.tenantId, { name, phone });
      }
      assertPointsOwner(o, { customerId, discountCents });
      if (o.paymentMethod === 'tab' && (methodChanged || totalCents !== o.totalCents || customerId !== o.customerId)) await assertNoTabPayment(trx, id);
      if (method === 'tab' && (methodChanged || totalCents > o.totalCents)) await assertTabLimit(trx, customerId!, totalCents, id);
      await withReason(trx, dto.reason);
      await trx
        .updateTable('orders')
        .set({
          customerName: name,
          customerPhone: phone,
          customerId,
          notes: dto.notes !== undefined ? dto.notes.trim() || null : o.notes,
          deliveryFeeCents,
          discountCents,
          ...(o.pointsUsed && !discountCents ? NO_POINTS : {}),
          extraFeeCents,
          totalCents,
          paymentMethod: method,
          // virou fiado: fica a receber; deixou de ser: foi pago na forma escolhida
          ...(methodChanged ? { isPaid: method !== 'tab', changeForCents: null, tabSettledAt: null, tabSettledBy: null, tabSettledWith: null } : {}),
        })
        .where('id', '=', id)
        .execute();
      // entrega ainda não paga ao entregador: o valor dele acompanha a taxa
      if (deliveryFeeCents !== o.deliveryFeeCents) await refreshPendingCourierFees(trx, { orderId: id });
    });
    return this.get(user, id);
  }

  /** Concluído volta para Entrega; cancelado volta para a etapa em que estava. */
  async reopen(user: AuthUser, id: string, reason: string) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx.selectFrom('orders').select(['status', 'externalId']).where('id', '=', id).forUpdate().executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      if (o.status !== 'completed' && o.status !== 'cancelled') throw new BadRequestException('Este pedido já está em andamento');
      await withReason(trx, reason);
      if (o.status === 'completed') {
        await trx.updateTable('orders').set({ status: 'dispatch', completedAt: null }).where('id', '=', id).execute();
        await syncDeliveryOnStatus(trx, id, 'completed', 'dispatch');
        return;
      }
      // a plataforma já cancelou (e estornou) do lado dela
      if (o.externalId) throw new BadRequestException('Pedido cancelado na plataforma não pode ser reaberto. Lance um pedido novo.');
      const last = await trx
        .selectFrom('orderStatusHistory')
        .select('fromStatus')
        .where('orderId', '=', id)
        .where('toStatus', '=', 'cancelled')
        .orderBy('id', 'desc')
        .executeTakeFirst();
      await trx
        .updateTable('orders')
        .set({ status: last?.fromStatus ?? 'preparing', cancelReason: null, cancelledAt: null })
        .where('id', '=', id)
        .execute();
    });
    return this.get(user, id);
  }

  private async buildOrderFields(
    trx: Trx,
    user: AuthUser,
    storeId: string,
    store: { city: string; state: string; useWaiters: boolean; serviceFeePercent: string | number | null; acceptsTab: boolean },
    dto: ManualOrderDto,
    orderId?: string,
  ) {
    // preços sempre recalculados pelo cardápio; o gestor pode vender item esgotado ou fora do catálogo
    const pricingData = await loadPricingData(trx, storeId, dto.items);
    let cart: ReturnType<typeof priceCart>;
    try {
      cart = priceCart(dto.items, pricingData, { enforceAvailability: false, enforceSellable: false, allowOpenPrice: true, allowExactWeight: true });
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
        number: houseNumber(a.number),
        complement: a.complement?.trim() || null,
        reference: a.reference?.trim() || null,
        neighborhood: neighborhoodName,
        city: store.city,
        state: store.state,
      };
    }

    if (dto.pointsRewardId && dto.discountCents) throw new BadRequestException('Use o desconto ou os pontos: os dois juntos não dá');
    const reward = dto.pointsRewardId
      ? await applyReward(trx, {
          rewardId: dto.pointsRewardId,
          storeId,
          tenantId: user.tenantId,
          customerId: dto.customer.id,
          phone: dto.customer.phone?.replace(/\D/g, '') || null,
          items: cart.items,
          pricing: pricingData,
          subtotalCents: cart.subtotalCents,
          deliveryFeeCents,
          orderType: dto.type,
        })
      : null;
    const discountCents = reward?.discountCents ?? dto.discountCents ?? 0;
    if (discountCents > cart.subtotalCents + deliveryFeeCents) throw new BadRequestException('O desconto é maior que o valor do pedido');
    const table = dto.type === 'dine_in' ? dto.tableLabel?.trim() || null : null;
    if (table) assertTableLabel(table);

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
    if (dto.paymentMethod === 'tab' || dto.customer.id || dto.customer.courierId) {
      customerId = await tabCustomer(trx, user.tenantId, { id: dto.customer.id, courierId: dto.customer.courierId, name, phone });
      if (dto.paymentMethod === 'tab') await assertTabLimit(trx, customerId, totalCents, orderId);
    } else if (phone) {
      customerId = await saveCustomer(trx, user.tenantId, name, phone);
    } else if (dto.customer.name?.trim()) {
      customerId = await saveCustomerName(trx, user.tenantId, name);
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
        people: dto.type === 'dine_in' ? dto.people : null,
        subtotalCents: cart.subtotalCents,
        deliveryFeeCents,
        discountCents,
        ...(reward ? { pointsUsed: reward.points, pointsReward: reward.label, pointsRewardKind: reward.kind } : {}),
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
    const variants = phoneVariants(digits);
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const [customer, stats, recent] = await Promise.all([
        trx.selectFrom('customers').select(['name', 'phone', 'editedAt']).where('phone', 'in', variants).executeTakeFirst(),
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
      const name = (customer?.editedAt ? customer.name : recent[0]?.customerName) ?? customer?.name ?? null;
      const program = await activePoints(trx);
      const account = program && (await customerByPhone(trx, user.tenantId, digits));
      const points = program && { balance: account ? await pointsBalance(trx, account.id) : 0, rewards: await storeRewards(trx, storeId) };
      return {
        found: !!(customer || recent.length),
        name,
        ordersCount: Number(stats.orders),
        cancelledCount: Number(stats.cancelled),
        totalSpentCents: Number(stats.spent ?? 0),
        lastOrderAt: stats.lastAt,
        addresses,
        points,
      };
    });
  }

  /**
   * Pessoas pelo nome (Novo pedido), sem acentos: quem já pediu nesta loja, funcionários, entregadores e cadastros do painel.
   * Com quantos pedidos, a data do último e o fiado em aberto. Até 8; funcionários e entregadores primeiro.
   */
  customerSearch(user: AuthUser, storeId: string, rawName: string) {
    const words = rawName.trim().split(/\s+/).filter((w) => w.length > 0).slice(0, 5);
    if (words.join('').length < 2) throw new BadRequestException('Digite ao menos 2 letras do nome');
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const likes = words.map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
      const named = (column: string) => sql<boolean>`${sql.join(likes.map((l) => sql`search_norm(${sql.ref(column)}) LIKE search_norm(${l})`), sql` AND `)}`;
      const people = await trx
        .selectFrom('customers as c')
        .leftJoin(
          (eb) =>
            eb
              .selectFrom('orders as o')
              .select([
                'o.customerId',
                sql<number>`count(*) FILTER (WHERE o.status <> 'cancelled')::int`.as('orders'),
                sql<Date>`max(o.placed_at)`.as('lastAt'),
                sql<number>`coalesce(sum(o.total_cents - ${tabPaidCents}) FILTER (WHERE o.payment_method = 'tab' AND NOT o.is_paid AND o.status <> 'cancelled'), 0)::int`.as('openCents'),
              ])
              .where('o.storeId', '=', storeId)
              .where('o.customerId', 'is not', null)
              .groupBy('o.customerId')
              .as('s'),
          (j) => j.onRef('s.customerId', '=', 'c.id'),
        )
        .select(['c.id', 'c.name', 'c.phone', 'c.kind', 's.orders', 's.lastAt', sql<number>`(coalesce(s.open_cents, 0) + coalesce((SELECT sum(t.amount_cents - ${chargePaidCents}) FROM tab_charges t WHERE t.customer_id = c.id AND t.store_id = ${storeId}), 0))::int`.as('openCents')])
        .where((eb) => eb.or([eb('s.customerId', 'is not', null), eb('c.editedAt', 'is not', null), eb('c.kind', '<>', 'customer')]))
        .where(named('c.name'))
        .orderBy(sql`c.kind <> 'customer'`, 'desc')
        .orderBy(sql`s.last_at DESC NULLS LAST`)
        .limit(8)
        .execute();
      // entregador da loja que ainda não tem conta
      const couriers = await trx
        .selectFrom('couriers as k')
        .select(['k.id', 'k.name', 'k.phone'])
        .where('k.isActive', '=', true)
        .where(named('k.name'))
        .where(sql<boolean>`NOT EXISTS (SELECT 1 FROM customers c WHERE c.courier_id = k.id)`)
        .where(sql<boolean>`(NOT EXISTS (SELECT 1 FROM courier_stores cs WHERE cs.courier_id = k.id) OR EXISTS (SELECT 1 FROM courier_stores cs WHERE cs.courier_id = k.id AND cs.store_id = ${storeId}))`)
        .orderBy('k.name')
        .limit(4)
        .execute();
      return [
        ...couriers.map((k) => ({ id: null, courierId: k.id, kind: 'courier', phone: k.phone as string | null, name: k.name, ordersCount: 0, lastOrderAt: null as Date | null, openCents: 0 })),
        ...people.map((c) => ({ id: c.id, courierId: null, kind: c.kind, phone: c.phone, name: c.name, ordersCount: c.orders ?? 0, lastOrderAt: c.lastAt, openCents: c.openCents })),
      ].slice(0, 8);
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
      .selectFrom('orderItems as i')
      .leftJoin('products as p', 'p.id', 'i.productId')
      .leftJoin('categories as c', 'c.id', 'p.categoryId')
      .leftJoin('categories as pc', (j) => j.on(sql<boolean>`pc.id::text = i.pizza->>'categoryId'`))
      .select(['i.id', 'i.orderId', 'i.productId', 'i.pizza', 'i.name', 'i.quantity', 'i.soldByWeight', 'i.unitPriceCents', 'i.totalCents', 'i.notes', 'i.launchedBy'])
      // setor de preparo, para a impressora de cada um; sem cadastro (plataformas), a cozinha
      .select(sql<string>`coalesce(c.kitchen_station, pc.kitchen_station, 'kitchen')`.as('station'))
      .where('i.orderId', 'in', ids)
      .orderBy('i.id')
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
