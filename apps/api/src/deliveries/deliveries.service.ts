import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { assertOwnStores, defaultOwnStores } from '../common/store-scope';
import { openTabItems, spread, undoTabPayments } from '../tabs/tab-account';
import { savePayment } from '../tabs/tabs.module';
import { DatabaseService, Trx } from '../db/database.service';
import { CreateCourierDto, CreatePaymentDto, DispatchDto, OrganizeRouteDto, ReportQueryDto, UpdateCourierDto } from './deliveries.dto';
import { closeRoutes, recalcRouteFees, refreshPendingCourierFees, removeFromRoute, startRouteTx } from './delivery-sync';
import { routeDepartedAt, routeStarted } from './route-state';
import { assertReadyToComplete } from '../orders/orders.service';

/** "Fica com a taxa de entrega" = % da taxa com 100%. Aceita o apelido vindo de telas antigas. */
function normalizePay<T extends { payType?: string; payValue?: number }>(dto: T): Omit<T, 'payType'> & { payType: Exclude<T['payType'], 'full_fee'> } {
  type Out = Omit<T, 'payType'> & { payType: Exclude<T['payType'], 'full_fee'> };
  if (dto.payType === 'full_fee') return { ...dto, payType: 'percent_of_fee', payValue: 10_000 } as unknown as Out;
  if (dto.payType === 'percent_of_fee' && dto.payValue !== undefined && dto.payValue > 10_000) {
    throw new BadRequestException('O percentual não pode passar de 100%');
  }
  return dto as unknown as Out;
}

const COURIER_COLUMNS = ['id', 'name', 'phone', 'document', 'vehicle', 'vehiclePlate', 'payType', 'payValue', 'isActive', 'createdAt'] as const;

/** Quanto o entregador recebe por um pedido, pela regra dele no momento do despacho. */
export function feeForOrder(courier: { payType: string; payValue: number } | null, deliveryFeeCents: number) {
  if (!courier) return 0;
  if (courier.payType === 'fixed_per_delivery') return courier.payValue;
  if (courier.payType === 'percent_of_fee') return Math.round((deliveryFeeCents * courier.payValue) / 10_000);
  return 0; // diária: paga por dia trabalhado, no acerto
}

/** Entregou há menos que isso e não está na fila: "voltando". */
const RETURNING_MIN = 60;

/** Dia (YYYY-MM-DD) da entrega no fuso da loja. */
const deliveredDay = sql<string>`to_char(dor.delivered_at AT TIME ZONE s.timezone, 'YYYY-MM-DD')`;

@Injectable()
export class DeliveriesService {
  constructor(private readonly database: DatabaseService) {}

  // ------------------------------------------------------------ entregadores

  listCouriers(user: AuthUser) {
    return this.database.withTenant(user, async (trx) => {
      const [couriers, links] = await Promise.all([
        trx.selectFrom('couriers').select(COURIER_COLUMNS).orderBy('isActive', 'desc').orderBy('name').execute(),
        trx.selectFrom('courierStores').select(['courierId', 'storeId']).execute(),
      ]);
      // quem cuida só de algumas lojas não vê os vínculos com as outras: avisa que o entregador é compartilhado
      const outside = new Set<string>();
      if (user.storeIds) {
        const mine = new Set(user.storeIds);
        const all = await this.database.withTenant({ tenantId: user.tenantId }, (t) => t.selectFrom('courierStores').select(['courierId', 'storeId']).execute());
        all.filter((l) => !mine.has(l.storeId)).forEach((l) => outside.add(l.courierId));
      }
      return couriers.map((c) => ({
        ...c,
        storeIds: links.filter((l) => l.courierId === c.id).map((l) => l.storeId),
        ...(user.storeIds ? { otherStores: outside.has(c.id) } : {}),
      }));
    });
  }

  createCourier(user: AuthUser, dto: CreateCourierDto) {
    const { storeIds: asked, ...data } = normalizePay(dto);
    const storeIds = defaultOwnStores(user, asked) ?? undefined;
    assertOwnStores(user, storeIds, 'entregador');
    return this.database.withTenant(user, async (trx) => {
      const c = await trx
        .insertInto('couriers')
        .values({ ...data, phone: data.phone.replace(/\D/g, ''), tenantId: user.tenantId })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.setStores(trx, user, c.id, storeIds ?? []);
      return this.getCourier(trx, c.id);
    });
  }

  async updateCourier(user: AuthUser, id: string, dto: UpdateCourierDto) {
    const { storeIds, ...data } = normalizePay(dto);
    if (user.storeIds) {
      // vê todos os vínculos (inclusive de lojas que este usuário não acessa)
      const links = await this.database.withTenant({ tenantId: user.tenantId }, (trx) =>
        trx.selectFrom('courierStores').select('storeId').where('courierId', '=', id).execute(),
      );
      assertOwnStores(user, links.map((l) => l.storeId), 'entregador');
      if (storeIds) assertOwnStores(user, storeIds, 'entregador');
    }
    return this.database.withTenant(user, async (trx) => {
      if (Object.keys(data).length) {
        const res = await trx
          .updateTable('couriers')
          .set({ ...data, ...(data.phone ? { phone: data.phone.replace(/\D/g, '') } : {}) })
          .where('id', '=', id)
          .executeTakeFirst();
        if (!res.numUpdatedRows) throw new NotFoundException('Entregador não encontrado');
        // mudou a forma de pagamento: entregas ainda não pagas passam a seguir a regra nova
        if (data.payType !== undefined || data.payValue !== undefined) await refreshPendingCourierFees(trx, { courierId: id });
        // desativado: encerra também o acesso ao app (ele segue vendo histórico e saldo a receber)
        if (data.isActive === false) {
          await trx
            .updateTable('courierLinks')
            .set({ status: 'revoked', decidedAt: new Date(), decidedBy: user.userId || null })
            .where('courierId', '=', id)
            .where('tenantId', '=', user.tenantId)
            .where('status', '=', 'active')
            .execute();
        }
      }
      if (storeIds) await this.setStores(trx, user, id, storeIds);
      return this.getCourier(trx, id);
    });
  }

  private async getCourier(trx: Trx, id: string) {
    const c = await trx.selectFrom('couriers').select(COURIER_COLUMNS).where('id', '=', id).executeTakeFirst();
    if (!c) throw new NotFoundException('Entregador não encontrado');
    const links = await trx.selectFrom('courierStores').select('storeId').where('courierId', '=', id).execute();
    return { ...c, storeIds: links.map((l) => l.storeId) };
  }

  private async setStores(trx: Trx, user: AuthUser, courierId: string, storeIds: string[]) {
    const unique = [...new Set(storeIds)];
    if (unique.length) {
      const found = await trx.selectFrom('stores').select('id').where('id', 'in', unique).execute();
      if (found.length !== unique.length) throw new BadRequestException('Loja inválida');
    }
    await trx.deleteFrom('courierStores').where('courierId', '=', courierId).execute();
    if (unique.length) {
      await trx
        .insertInto('courierStores')
        .values(unique.map((storeId) => ({ courierId, storeId, tenantId: user.tenantId })))
        .execute();
    }
  }

  /** Entregadores ativos que atendem a loja (sem loja vinculada = atende todas). */
  private availableCouriers(trx: Trx, storeId: string) {
    return trx
      .selectFrom('couriers as c')
      .select(['c.id', 'c.name', 'c.phone', 'c.vehicle', 'c.payType', 'c.payValue'])
      .where('c.isActive', '=', true)
      .where((eb) =>
        eb.or([
          eb.not(eb.exists(eb.selectFrom('courierStores as cs').select('cs.storeId').whereRef('cs.courierId', '=', 'c.id'))),
          eb.exists(eb.selectFrom('courierStores as cs').select('cs.storeId').whereRef('cs.courierId', '=', 'c.id').where('cs.storeId', '=', storeId)),
        ]),
      )
      .orderBy('c.name');
  }

  private async findCourier(trx: Trx, storeId: string, courierId: string | null | undefined) {
    if (!courierId) return null;
    const courier = await this.availableCouriers(trx, storeId).where('c.id', '=', courierId).executeTakeFirst();
    if (!courier) throw new BadRequestException('Entregador inativo ou não atende esta loja');
    return courier;
  }

  // ---------------------------------------------------------------- despacho

  /**
   * Cria uma rota: um entregador leva um ou mais pedidos de entrega.
   * - normal: os pedidos vão para "Entrega";
   * - complete=true ("Quem entregou?"): a rota já nasce entregue e os pedidos vão para "Concluído".
   * Os pedidos saem de qualquer rota anterior ainda não entregue.
   */
  dispatch(user: AuthUser, storeId: string, dto: DispatchDto) {
    const orderIds = [...new Set(dto.orderIds)];
    return this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const courier = await this.findCourier(trx, storeId, dto.courierId);

      const orders = (
        await trx
          .selectFrom('orders')
          .select(['id', 'number', 'type', 'status', 'deliveryFeeCents', 'paymentMethod', 'isPaid'])
          .where('id', 'in', orderIds)
          .where('storeId', '=', storeId)
          .forUpdate()
          .execute()
      ).sort((a, b) => orderIds.indexOf(a.id) - orderIds.indexOf(b.id)); // paradas na ordem enviada (rota otimizada)
      if (orders.length !== orderIds.length) throw new BadRequestException('Pedido não encontrado nesta loja');
      for (const o of orders) {
        if (o.type !== 'delivery') throw new BadRequestException(`O pedido #${o.number} não é de entrega`);
        if (o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException(`O pedido #${o.number} já foi finalizado`);
        if (dto.complete) assertReadyToComplete(o);
      }

      // tira de rotas anteriores ainda não entregues (troca de entregador)
      for (const id of orderIds) await removeFromRoute(trx, id);

      const deliveryId = await this.createRoute(trx, user, storeId, courier, orders, dto.complete ?? false);

      if (dto.complete) {
        // já entregue: conclui (o trigger registra horário, histórico e avisa o kanban)
        await trx
          .updateTable('orders')
          .set({
            status: 'completed',
            preparingAt: sql<Date>`coalesce(preparing_at, now())`,
            dispatchedAt: sql<Date>`coalesce(dispatched_at, now())`,
          })
          .where('id', 'in', orderIds)
          .execute();
      } else {
        const toMove = orders.filter((o) => o.status !== 'dispatch').map((o) => o.id);
        if (toMove.length) {
          await trx
            .updateTable('orders')
            .set({ status: 'dispatch', preparingAt: sql<Date>`coalesce(preparing_at, now())` })
            .where('id', 'in', toMove)
            .execute();
        }
        // pedido que já estava em "Entrega" só trocou de entregador: avisa o kanban mesmo assim
        const already = orders.filter((o) => o.status === 'dispatch').map((o) => o.id);
        if (already.length) await trx.updateTable('orders').set({ updatedAt: sql<Date>`now()` }).where('id', 'in', already).execute();
      }

      return { deliveryId, courierId: courier?.id ?? null, orders: orderIds.length };
    });
  }

  private async createRoute(
    trx: Trx,
    user: AuthUser,
    storeId: string,
    courier: { id: string; payType: string; payValue: number } | null,
    orders: { id: string; deliveryFeeCents: number }[],
    delivered: boolean,
    times?: { departedAt: Date | null; deliveredAt: Date | null },
  ) {
    const fees = new Map(orders.map((o) => [o.id, feeForOrder(courier, o.deliveryFeeCents)]));
    const now = sql<Date>`now()`;
    const delivery = await trx
      .insertInto('deliveries')
      .values({
        tenantId: user.tenantId,
        storeId,
        courierId: courier?.id ?? null,
        // em andamento: nasce aguardando saída (o entregador inicia a rota; ver route-state.ts)
        status: delivered ? 'delivered' : 'assigned',
        assignedAt: times?.departedAt ?? now,
        departedAt: delivered ? (times?.departedAt ?? now) : null,
        finishedAt: delivered ? (times?.deliveredAt ?? now) : null,
        courierFeeCents: [...fees.values()].reduce((a, b) => a + b, 0),
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('deliveryOrders')
      .values(
        orders.map((o, i) => ({
          tenantId: user.tenantId,
          deliveryId: delivery.id,
          orderId: o.id,
          stopSequence: i + 1,
          courierFeeCents: fees.get(o.id) ?? 0,
          deliveredAt: delivered ? (times?.deliveredAt ?? now) : null,
        })),
      )
      .execute();
    return delivery.id;
  }

  /**
   * Define ou troca o entregador de um pedido de entrega.
   * - em andamento: igual ao despacho (vai para "Entrega" com esse entregador);
   * - já concluído: corrige quem entregou (se ainda não foi pago ao entregador).
   */
  assignCourier(user: AuthUser, orderId: string, courierId: string | null | undefined) {
    return this.database.withTenant(user, async (trx) => {
      const order = await trx
        .selectFrom('orders')
        .select(['id', 'storeId', 'number', 'type', 'status', 'deliveryFeeCents', 'dispatchedAt', 'completedAt'])
        .where('id', '=', orderId)
        .forUpdate()
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      if (order.type !== 'delivery') throw new BadRequestException('O pedido não é de entrega');
      if (order.status === 'cancelled') throw new BadRequestException('Pedido cancelado');

      if (order.status !== 'completed') {
        return { redirect: 'dispatch' as const, storeId: order.storeId };
      }

      const paid = await trx.selectFrom('deliveryOrders').select('paymentId').where('orderId', '=', orderId).where('paymentId', 'is not', null).executeTakeFirst();
      if (paid) throw new BadRequestException('Esta entrega já foi paga ao entregador. Estorne o pagamento antes de trocar.');

      const courier = await this.findCourier(trx, order.storeId, courierId);
      // apaga o vínculo antigo (inclusive o já entregue) e as rotas que ficarem vazias
      const old = await trx.deleteFrom('deliveryOrders').where('orderId', '=', orderId).returning('deliveryId').execute();
      if (old.length) {
        await trx
          .deleteFrom('deliveries')
          .where(
            'id',
            'in',
            old.map((o) => o.deliveryId),
          )
          .where((eb) => eb.not(eb.exists(eb.selectFrom('deliveryOrders as x').select('x.orderId').whereRef('x.deliveryId', '=', 'deliveries.id'))))
          .execute();
        await sql`UPDATE deliveries d SET courier_fee_cents = COALESCE((SELECT sum(courier_fee_cents) FROM delivery_orders x WHERE x.delivery_id = d.id), 0)
                  WHERE d.id = ANY(${old.map((o) => o.deliveryId)}::uuid[])`.execute(trx);
      }
      await this.createRoute(trx, user, order.storeId, courier, [order], true, {
        departedAt: order.dispatchedAt,
        deliveredAt: order.completedAt,
      });
      await trx.updateTable('orders').set({ updatedAt: sql<Date>`now()` }).where('id', '=', orderId).execute();
      return { redirect: null, storeId: order.storeId };
    });
  }

  /** Tira o pedido da rota (fica em "Entrega" sem entregador). */
  async unassign(user: AuthUser, orderId: string) {
    await this.database.withTenant(user, async (trx) => {
      const o = await trx.selectFrom('orders').select('id').where('id', '=', orderId).executeTakeFirst();
      if (!o) throw new NotFoundException('Pedido não encontrado');
      await removeFromRoute(trx, orderId);
      await trx.updateTable('orders').set({ updatedAt: sql<Date>`now()` }).where('id', '=', orderId).execute();
    });
  }

  // --------------------------------------------------------------- organizar

  /**
   * Define a ordem das entregas que faltam e junta numa rota só (a `deliveryId`):
   * `orderIds` = paradas pendentes na ordem desejada. Pode incluir pendentes de outras
   * saídas abertas do mesmo entregador na mesma loja (motoboy saiu com mais pedidos
   * depois): elas mudam para esta rota. As já entregues ficam como estão, antes das pendentes.
   */
  organizeRoute(user: AuthUser, deliveryId: string, dto: OrganizeRouteDto) {
    const orderIds = [...new Set(dto.orderIds)];
    return this.database.withTenant(user, async (trx) => {
      const target = await trx
        .selectFrom('deliveries')
        .select(['id', 'storeId', 'courierId', 'status'])
        .where('id', '=', deliveryId)
        .forUpdate()
        .executeTakeFirst();
      if (!target) throw new NotFoundException('Rota não encontrada');
      if (target.status !== 'assigned' && target.status !== 'on_route') throw new BadRequestException('Esta rota já foi concluída');

      // pendentes que podem entrar: desta rota e (com entregador) das outras saídas abertas dele na loja
      const open = await trx
        .selectFrom('deliveryOrders as dor')
        .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
        .select(['dor.orderId', 'dor.deliveryId'])
        .where('dor.deliveredAt', 'is', null)
        .where('d.status', 'in', ['assigned', 'on_route'])
        .where('d.storeId', '=', target.storeId)
        .where((eb) => (target.courierId ? eb('d.courierId', '=', target.courierId) : eb('d.id', '=', target.id)))
        .execute();
      const from = new Map(open.map((r) => [r.orderId, r.deliveryId]));
      const missing = open.filter((r) => r.deliveryId === target.id && !orderIds.includes(r.orderId));
      if (missing.length) throw new BadRequestException('Mande todas as entregas pendentes da rota, na nova ordem');
      if (orderIds.some((id) => !from.has(id))) throw new BadRequestException('Pedido fora das entregas pendentes deste entregador');

      const delivered = await trx.selectFrom('deliveryOrders').select('orderId').where('deliveryId', '=', target.id).where('deliveredAt', 'is not', null).orderBy('stopSequence').execute();
      const sources = [...new Set(orderIds.map((id) => from.get(id)!).filter((d) => d !== target.id))];

      // reescreve a sequência: entregues primeiro (como estavam), depois as pendentes na ordem pedida
      const sequence = [...delivered.map((r) => r.orderId), ...orderIds];
      for (const [i, orderId] of sequence.entries()) {
        await trx
          .updateTable('deliveryOrders')
          .set({ deliveryId: target.id, stopSequence: i + 1 })
          .where('orderId', '=', orderId)
          .where((eb) => eb.or([eb('deliveryId', '=', target.id), eb.and([eb('deliveryId', 'in', sources.length ? sources : [target.id]), eb('deliveredAt', 'is', null)])]))
          .execute();
      }

      if (sources.length) {
        // saídas que ficaram vazias somem; as que só têm entregues fecham
        await trx
          .deleteFrom('deliveries')
          .where('id', 'in', sources)
          .where((eb) => eb.not(eb.exists(eb.selectFrom('deliveryOrders as x').select('x.orderId').whereRef('x.deliveryId', '=', 'deliveries.id'))))
          .execute();
        await closeRoutes(trx, sources);
        await recalcRouteFees(trx, [target.id, ...sources]);
      }
      // avisa o kanban/Agora (os cards mostram a rota)
      await trx.updateTable('orders').set({ updatedAt: sql<Date>`now()` }).where('id', 'in', orderIds).execute();
      return { deliveryId: target.id, stops: sequence.length, merged: sources.length };
    });
  }

  /** "Saiu": a rota passa a em andamento (o cliente vê "Saiu para entrega"). */
  startRoute(user: AuthUser, deliveryId: string) {
    return this.database.withTenant(user, (trx) => startRouteTx(trx, deliveryId));
  }

  // ------------------------------------------------------------------- agora

  /** Situação dos entregadores da loja: livre ou em rota (com os pedidos) + resumo do dia. */
  now(user: AuthUser, storeId: string) {
    return this.database.withTenant(user, async (trx) => {
      const store = await trx
        .selectFrom('stores')
        .select(['id', 'timezone', 'name', sql<number | null>`ST_Y(location::geometry)`.as('lat'), sql<number | null>`ST_X(location::geometry)`.as('lng')])
        .where('id', '=', storeId)
        .executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const couriers = await this.availableCouriers(trx, storeId).execute();

      const open = await trx
        .selectFrom('deliveries as d')
        .innerJoin('deliveryOrders as dor', 'dor.deliveryId', 'd.id')
        .innerJoin('orders as o', 'o.id', 'dor.orderId')
        .select([
          'd.id as deliveryId',
          'd.courierId',
          'd.assignedAt',
          routeStarted('d').as('started'),
          routeDepartedAt('d').as('departedAt'),
          'd.courierLat',
          'd.courierLng',
          'd.courierAccuracyM',
          'd.courierSeenAt',
          sql<number | null>`ST_Y(o.delivery_location::geometry)`.as('lat'),
          sql<number | null>`ST_X(o.delivery_location::geometry)`.as('lng'),
          'o.id as orderId',
          'o.number',
          'o.customerName',
          'o.deliveryAddress',
          'o.totalCents',
          'o.paymentMethod',
          'o.paymentBrand',
          'o.changeForCents',
          'o.isPaid',
          'dor.deliveredAt',
          'dor.stopSequence',
        ])
        .where('d.storeId', '=', storeId)
        .where('d.status', 'in', ['assigned', 'on_route'])
        .orderBy('d.assignedAt')
        .orderBy('dor.stopSequence')
        .execute();

      // entregas concluídas hoje (no fuso da loja), por entregador
      const today = await trx
        .selectFrom('deliveryOrders as dor')
        .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
        .select(['d.courierId', (eb) => eb.fn.countAll<string>().as('count'), (eb) => eb.fn.sum<string>('dor.courierFeeCents').as('fees')])
        .where('d.storeId', '=', storeId)
        .where('dor.deliveredAt', 'is not', null)
        .where(sql<boolean>`(dor.delivered_at AT TIME ZONE ${store.timezone})::date = (now() AT TIME ZONE ${store.timezone})::date`)
        .groupBy('d.courierId')
        .execute();

      const routesOf = (courierId: string | null) => {
        const rows = open.filter((r) => r.courierId === courierId);
        const ids = [...new Set(rows.map((r) => r.deliveryId))];
        return ids.map((id) => {
          const stops = rows.filter((r) => r.deliveryId === id);
          return {
            deliveryId: id,
            /** saiu? (marcado pelo entregador/loja, entregou alguma parada ou passou o tempo da saída automática) */
            started: stops[0].started,
            assignedAt: stops[0].assignedAt,
            departedAt: stops[0].departedAt,
            /** última posição enviada pela página da rota (null = nunca enviou) */
            position:
              stops[0].courierLat != null && stops[0].courierLng != null && stops[0].courierSeenAt
                ? { lat: stops[0].courierLat, lng: stops[0].courierLng, accuracyM: stops[0].courierAccuracyM, seenAt: stops[0].courierSeenAt }
                : null,
            orders: stops.map(
              ({ deliveryId: _d, courierId: _c, departedAt: _p, started: _s, assignedAt: _a, courierLat: _y, courierLng: _x, courierAccuracyM: _m, courierSeenAt: _t, ...s }) => s,
            ),
          };
        });
      };

      // fila da loja (ordem de chegada), última entrega de cada um e chamadas
      const [queue, lastDrop, calls, apps, ready] = await Promise.all([
        trx.selectFrom('courierQueue').select(['courierId', 'storeId', 'arrivedAt', 'source']).execute(),
        trx
          .selectFrom('deliveryOrders as dor')
          .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
          .select(['d.courierId', (eb) => eb.fn.max('dor.deliveredAt').as('at')])
          .where('d.storeId', '=', storeId)
          .where('dor.deliveredAt', '>', sql<Date>`now() - make_interval(mins => ${RETURNING_MIN})`)
          .groupBy('d.courierId')
          .execute(),
        trx
          .selectFrom('courierCalls')
          .select(['id', 'courierId', 'chainId', 'auto', 'status', 'expiresAt', 'answeredAt', 'createdAt', 'orderIds', sql<number>`greatest(0, ceil(extract(epoch from expires_at - now())))::int`.as('secondsLeft')])
          .where('storeId', '=', storeId)
          .where('createdAt', '>', sql<Date>`now() - interval '30 minutes'`)
          .orderBy('createdAt', 'desc')
          .execute(),
        this.database.db.selectFrom('courierLinks').select('courierId').where('tenantId', '=', user.tenantId).where('status', '=', 'active').execute(),
        // pedidos de entrega ainda sem entregador (para escolher na chamada)
        trx
          .selectFrom('orders as o')
          .select(['o.id', 'o.number', 'o.status', 'o.customerName', 'o.deliveryAddress', 'o.deliveryFeeCents'])
          .where('o.storeId', '=', storeId)
          .where('o.type', '=', 'delivery')
          .where('o.status', 'in', ['placed', 'preparing', 'dispatch'])
          .where((eb) =>
            eb.not(
              eb.exists(
                eb
                  .selectFrom('deliveryOrders as x')
                  .innerJoin('deliveries as y', 'y.id', 'x.deliveryId')
                  .select('x.orderId')
                  .whereRef('x.orderId', '=', 'o.id')
                  .where('y.status', 'in', ['assigned', 'on_route'])
                  .where('y.courierId', 'is not', null),
              ),
            ),
          )
          .orderBy('o.number')
          .limit(40)
          .execute(),
      ]);
      const here = queue.filter((q) => q.storeId === storeId).sort((a, b) => +new Date(a.arrivedAt) - +new Date(b.arrivedAt));
      const withApp = new Set(apps.map((a) => a.courierId));
      const openCall = (id: string) => calls.find((k) => k.courierId === id && (k.status === 'ringing' || k.status === 'accepted'));
      // última chamada que ninguém aceitou (aviso na tela por 5 min)
      const lastChain = calls[0]?.chainId;
      const chain = calls.filter((k) => k.chainId === lastChain);
      const missed =
        chain.length && chain.every((k) => k.status === 'refused' || k.status === 'expired') && Date.now() - +new Date(chain[0].answeredAt ?? chain[0].createdAt) < 5 * 60_000
          ? { at: chain[0].answeredAt ?? chain[0].createdAt, tried: chain.length }
          : null;

      return {
        missedCall: missed,
        readyOrders: ready.map((o) => ({
          id: o.id,
          number: o.number,
          status: o.status,
          customerName: o.customerName,
          neighborhood: (o.deliveryAddress as { neighborhood?: string } | null)?.neighborhood ?? null,
          deliveryFeeCents: o.deliveryFeeCents,
        })),
        couriers: couriers.map((c) => {
          const t = today.find((x) => x.courierId === c.id);
          const routes = routesOf(c.id);
          const q = here.findIndex((x) => x.courierId === c.id);
          const elsewhere = queue.find((x) => x.courierId === c.id && x.storeId !== storeId);
          const call = openCall(c.id);
          const last = lastDrop.find((x) => x.courierId === c.id)?.at ?? null;
          return {
            /** na_loja: na fila; voltando: entregou na última hora e ainda não chegou; fora: o resto */
            presence: routes.length ? ('on_route' as const) : q >= 0 ? ('in_store' as const) : elsewhere ? ('other_store' as const) : last ? ('returning' as const) : ('away' as const),
            queuePosition: q >= 0 ? q + 1 : null,
            arrivedAt: q >= 0 ? here[q].arrivedAt : null,
            arrivedBy: q >= 0 ? here[q].source : null,
            lastDeliveredAt: last,
            hasApp: withApp.has(c.id),
            // segundos contados pelo servidor: o relógio do aparelho pode estar adiantado ou atrasado
            call: call ? { id: call.id, status: call.status, expiresAt: call.expiresAt, secondsLeft: call.secondsLeft, auto: call.auto, orders: call.orderIds.length } : null,
            id: c.id,
            name: c.name,
            phone: c.phone,
            vehicle: c.vehicle,
            payType: c.payType,
            status: routes.length ? 'on_route' : 'available',
            routes,
            today: { deliveries: Number(t?.count ?? 0), feeCents: Number(t?.fees ?? 0) },
          };
        }),
        unassignedRoutes: routesOf(null),
        /** ponto da loja no mapa do "Agora" */
        store: { name: store.name, lat: store.lat, lng: store.lng },
      };
    });
  }

  // ------------------------------------------------------------------ acerto

  /** Entregas concluídas no período (datas no fuso de cada loja). */
  private deliveredInPeriod(trx: Trx, from: string, to: string, storeId?: string) {
    let q = trx
      .selectFrom('deliveryOrders as dor')
      .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
      .innerJoin('orders as o', 'o.id', 'dor.orderId')
      .innerJoin('stores as s', 's.id', 'd.storeId')
      .leftJoin('couriers as c', 'c.id', 'd.courierId')
      .select([
        'dor.deliveryId',
        'dor.orderId',
        'dor.paymentId',
        'dor.courierFeeCents',
        'dor.deliveredAt',
        'd.courierId',
        sql<Date>`coalesce(d.departed_at, d.assigned_at)`.as('departedAt'),
        'c.name as courierName',
        'c.payType',
        'c.payValue',
        's.name as storeName',
        'o.number',
        'o.customerName',
        'o.deliveryAddress',
        'o.deliveryFeeCents',
        'o.totalCents',
        deliveredDay.as('day'),
      ])
      .where('dor.deliveredAt', 'is not', null)
      .where('o.status', '=', 'completed')
      .where(sql<boolean>`(dor.delivered_at AT TIME ZONE s.timezone)::date BETWEEN ${from}::date AND ${to}::date`)
      .orderBy('dor.deliveredAt');
    if (storeId) q = q.where('d.storeId', '=', storeId);
    return q;
  }

  /** Dias já pagos como diária, por entregador. */
  private async paidDays(trx: Trx, courierIds: string[]) {
    if (!courierIds.length) return new Map<string, Set<string>>();
    const rows = await trx
      .selectFrom('courierPayments')
      .select(['courierId', sql<string[]>`array(select to_char(x, 'YYYY-MM-DD') from unnest(days) x)`.as('days')])
      .where('courierId', 'in', courierIds)
      .execute();
    const map = new Map<string, Set<string>>();
    for (const r of rows) {
      const set = map.get(r.courierId) ?? new Set<string>();
      r.days.forEach((d) => set.add(d));
      map.set(r.courierId, set);
    }
    return map;
  }

  /**
   * Acerto por entregador no período: quanto está pendente e quanto já foi pago,
   * com as entregas de cada um e os pagamentos registrados.
   */
  report(user: Pick<AuthUser, 'tenantId' | 'userId' | 'storeIds'>, q: ReportQueryDto, onlyCourierId?: string) {
    if (q.from > q.to) throw new BadRequestException('A data inicial é depois da final');
    return this.database.withTenant(user, async (trx) => {
      // app do entregador: só as entregas dele (mesma conta do acerto da loja)
      let dq = this.deliveredInPeriod(trx, q.from, q.to, q.storeId);
      if (onlyCourierId) dq = dq.where('d.courierId', '=', onlyCourierId);
      const rows = await dq.execute();
      const courierIds = [...new Set(rows.map((r) => r.courierId).filter((x): x is string => !!x))];
      const paidDaysBy = await this.paidDays(trx, courierIds);
      // fiado em aberto de cada entregador (pode ser descontado no pagamento)
      const tabs = await openTabItems(trx, { storeId: q.storeId, courierIds });

      const byCourier = new Map<string, typeof rows>();
      for (const r of rows) {
        const key = r.courierId ?? 'none';
        byCourier.set(key, [...(byCourier.get(key) ?? []), r]);
      }

      const couriers = [...byCourier.entries()].map(([key, list]) => {
        const first = list[0];
        const pending = list.filter((r) => !r.paymentId);
        const paid = list.filter((r) => r.paymentId);
        const alreadyPaidDays = paidDaysBy.get(key) ?? new Set<string>();
        const pendingDays = first.payType === 'daily' ? [...new Set(pending.map((r) => r.day))].filter((d) => !alreadyPaidDays.has(d)).sort() : [];
        const pendingDaily = pendingDays.length * (first.payValue ?? 0);
        return {
          courierId: key === 'none' ? null : key,
          courierName: first.courierName ?? 'Sem entregador definido',
          payType: first.payType,
          payValue: first.payValue,
          deliveries: list.length,
          daysWorked: new Set(list.map((r) => r.day)).size,
          customerFeesCents: list.reduce((n, r) => n + r.deliveryFeeCents, 0),
          pending: {
            deliveries: pending.length,
            feesCents: pending.reduce((n, r) => n + r.courierFeeCents, 0),
            days: pendingDays,
            dailyCents: pendingDaily,
            totalCents: pending.reduce((n, r) => n + r.courierFeeCents, 0) + pendingDaily,
          },
          paid: { deliveries: paid.length },
          tabOpenCents: tabs.filter((t) => t.courierId === key).reduce((n, t) => n + t.openCents, 0),
          lines: list.map(({ courierId: _c, courierName: _n, payType: _t, payValue: _v, ...l }) => ({ ...l, paid: !!l.paymentId })),
        };
      });
      couriers.sort((a, b) => b.pending.totalCents - a.pending.totalCents || b.deliveries - a.deliveries);

      // pagamentos cujo período cruza o filtro
      let pq = trx
        .selectFrom('courierPayments as p')
        .innerJoin('couriers as c', 'c.id', 'p.courierId')
        .leftJoin('users as u', 'u.id', 'p.paidBy')
        .select([
          'p.id',
          'p.courierId',
          'c.name as courierName',
          sql<string>`to_char(p.period_start, 'YYYY-MM-DD')`.as('periodStart'),
          sql<string>`to_char(p.period_end, 'YYYY-MM-DD')`.as('periodEnd'),
          'p.deliveries',
          'p.deliveryFeesCents',
          'p.dailyCents',
          'p.adjustmentCents',
          'p.tabDiscountCents',
          'p.totalCents',
          'p.notes',
          'p.paidAt',
          'u.name as paidByName',
        ])
        .where(sql<boolean>`p.period_start <= ${q.to}::date AND p.period_end >= ${q.from}::date`)
        .orderBy('p.paidAt', 'desc');
      if (onlyCourierId) pq = pq.where('p.courierId', '=', onlyCourierId);
      if (q.storeId) pq = pq.where((eb) => eb.or([eb('p.storeId', '=', q.storeId!), eb('p.storeId', 'is', null)]));
      const payments = await pq.execute();

      return {
        from: q.from,
        to: q.to,
        totals: {
          deliveries: rows.length,
          customerFeesCents: couriers.reduce((n, c) => n + c.customerFeesCents, 0),
          pendingCents: couriers.filter((c) => c.courierId).reduce((n, c) => n + c.pending.totalCents, 0),
          paidCents: payments.reduce((n, p) => n + p.totalCents, 0),
        },
        couriers,
        payments,
      };
    });
  }

  /**
   * Registra o pagamento de um entregador: tudo que estiver pendente no período
   * (entregas não pagas + diárias ainda não pagas) + ajuste. As entregas ficam marcadas como pagas.
   */
  createPayment(user: AuthUser, courierId: string, dto: CreatePaymentDto) {
    if (dto.from > dto.to) throw new BadRequestException('A data inicial é depois da final');
    return this.database.withTenant(user, async (trx) => {
      const courier = await trx.selectFrom('couriers').select(['id', 'payType', 'payValue']).where('id', '=', courierId).forUpdate().executeTakeFirst();
      if (!courier) throw new NotFoundException('Entregador não encontrado');

      const pending = (await this.deliveredInPeriod(trx, dto.from, dto.to, dto.storeId).where('d.courierId', '=', courierId).execute()).filter(
        (r) => !r.paymentId,
      );
      const paidDays = (await this.paidDays(trx, [courierId])).get(courierId) ?? new Set<string>();
      const days = courier.payType === 'daily' ? [...new Set(pending.map((r) => r.day))].filter((d) => !paidDays.has(d)).sort() : [];
      const feesCents = pending.reduce((n, r) => n + r.courierFeeCents, 0);
      const dailyCents = days.length * courier.payValue;
      const adjustmentCents = dto.adjustmentCents ?? 0;
      const tabDiscountCents = dto.tabDiscountCents ?? 0;
      const totalCents = feesCents + dailyCents + adjustmentCents - tabDiscountCents;

      if (!pending.length && !adjustmentCents) throw new BadRequestException('Nada pendente para este entregador no período');
      if (totalCents < 0) throw new BadRequestException('O desconto é maior que o valor a pagar');
      const tabs = tabDiscountCents ? await openTabItems(trx, { courierIds: [courierId], storeId: dto.storeId }, true) : [];
      if (tabDiscountCents > tabs.reduce((n, o) => n + o.openCents, 0)) throw new BadRequestException('O desconto é maior que o fiado em aberto deste entregador. Atualize a tela.');

      const payment = await trx
        .insertInto('courierPayments')
        .values({
          tenantId: user.tenantId,
          courierId,
          storeId: dto.storeId ?? null,
          periodStart: dto.from,
          periodEnd: dto.to,
          deliveries: pending.length,
          deliveryFeesCents: feesCents,
          dailyCents,
          adjustmentCents,
          tabDiscountCents,
          totalCents,
          days: sql<string[]>`${days}::date[]`,
          notes: dto.notes?.trim() || null,
          paidBy: user.userId,
        })
        .returning(['id', 'totalCents'])
        .executeTakeFirstOrThrow();

      for (const r of pending) {
        await trx
          .updateTable('deliveryOrders')
          .set({ paymentId: payment.id })
          .where('deliveryId', '=', r.deliveryId)
          .where('orderId', '=', r.orderId)
          .where('paymentId', 'is', null)
          .execute();
      }
      // fiado descontado: quita os itens mais antigos da conta, no caixa aberto de cada loja (não entra dinheiro na gaveta)
      const parts = spread(tabs, tabDiscountCents);
      for (const storeId of new Set(parts.map((p) => p.order.storeId))) {
        const register = await trx.selectFrom('cashRegisters').select('id').where('storeId', '=', storeId).where('closedAt', 'is', null).executeTakeFirst();
        const mine = parts.filter((p) => p.order.storeId === storeId);
        await savePayment(trx, user, {
          storeId,
          customerId: mine[0].order.customerId,
          method: 'courier',
          registerId: register?.id ?? null,
          courierPaymentId: payment.id,
          notes: null,
          parts: mine,
        });
      }
      return { id: payment.id, deliveries: pending.length, feesCents, dailyCents, adjustmentCents, tabDiscountCents, totalCents: payment.totalCents, days };
    });
  }

  /** Estorna um pagamento: as entregas voltam a ficar pendentes. */
  async deletePayment(user: AuthUser, id: string) {
    const res = await this.database.withTenant(user, async (trx) => {
      // o fiado descontado volta a ficar em aberto
      const tabs = await trx.selectFrom('tabPayments').select('id').where('courierPaymentId', '=', id).execute();
      await undoTabPayments(trx, tabs.map((t) => t.id));
      return trx.deleteFrom('courierPayments').where('id', '=', id).executeTakeFirst();
    });
    if (!res.numDeletedRows) throw new NotFoundException('Pagamento não encontrado');
  }
}
