import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import { CreateCourierDto, DispatchDto, ReportQueryDto, UpdateCourierDto } from './deliveries.dto';
import { removeFromRoute } from './delivery-sync';

const COURIER_COLUMNS = ['id', 'name', 'phone', 'document', 'vehicle', 'vehiclePlate', 'payType', 'payValue', 'isActive', 'createdAt'] as const;

/** Quanto o entregador recebe por um pedido, pela regra dele no momento do despacho. */
function feeForOrder(courier: { payType: string; payValue: number } | null, deliveryFeeCents: number) {
  if (!courier) return 0;
  if (courier.payType === 'fixed_per_delivery') return courier.payValue;
  if (courier.payType === 'percent_of_fee') return Math.round((deliveryFeeCents * courier.payValue) / 10_000);
  return 0; // diária: paga por dia trabalhado, no acerto
}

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
      return couriers.map((c) => ({ ...c, storeIds: links.filter((l) => l.courierId === c.id).map((l) => l.storeId) }));
    });
  }

  createCourier(user: AuthUser, dto: CreateCourierDto) {
    const { storeIds, ...data } = dto;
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

  updateCourier(user: AuthUser, id: string, dto: UpdateCourierDto) {
    const { storeIds, ...data } = dto;
    return this.database.withTenant(user, async (trx) => {
      if (Object.keys(data).length) {
        const res = await trx
          .updateTable('couriers')
          .set({ ...data, ...(data.phone ? { phone: data.phone.replace(/\D/g, '') } : {}) })
          .where('id', '=', id)
          .executeTakeFirst();
        if (!res.numUpdatedRows) throw new NotFoundException('Entregador não encontrado');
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

  // ---------------------------------------------------------------- despacho

  /**
   * Cria uma rota: um entregador leva um ou mais pedidos de entrega.
   * Os pedidos vão para a coluna "Entrega" e saem de qualquer rota anterior ainda não entregue.
   */
  dispatch(user: AuthUser, storeId: string, dto: DispatchDto) {
    const orderIds = [...new Set(dto.orderIds)];
    return this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');

      let courier: { id: string; payType: string; payValue: number } | null = null;
      if (dto.courierId) {
        courier = (await this.availableCouriers(trx, storeId).where('c.id', '=', dto.courierId).executeTakeFirst()) ?? null;
        if (!courier) throw new BadRequestException('Entregador inativo ou não atende esta loja');
      }

      const orders = await trx
        .selectFrom('orders')
        .select(['id', 'number', 'type', 'status', 'deliveryFeeCents'])
        .where('id', 'in', orderIds)
        .where('storeId', '=', storeId)
        .forUpdate()
        .execute();
      if (orders.length !== orderIds.length) throw new BadRequestException('Pedido não encontrado nesta loja');
      for (const o of orders) {
        if (o.type !== 'delivery') throw new BadRequestException(`O pedido #${o.number} não é de entrega`);
        if (o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException(`O pedido #${o.number} já foi finalizado`);
      }

      // tira de rotas anteriores ainda não entregues (troca de entregador)
      for (const id of orderIds) await removeFromRoute(trx, id);

      const fees = new Map(orders.map((o) => [o.id, feeForOrder(courier, o.deliveryFeeCents)]));
      const delivery = await trx
        .insertInto('deliveries')
        .values({
          tenantId: user.tenantId,
          storeId,
          courierId: courier?.id ?? null,
          status: 'on_route',
          assignedAt: sql<Date>`now()`,
          departedAt: sql<Date>`now()`,
          courierFeeCents: [...fees.values()].reduce((a, b) => a + b, 0),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('deliveryOrders')
        .values(
          orderIds.map((orderId, i) => ({
            tenantId: user.tenantId,
            deliveryId: delivery.id,
            orderId,
            stopSequence: i + 1,
            courierFeeCents: fees.get(orderId) ?? 0,
          })),
        )
        .execute();

      // pedidos vão para "Entrega" (o trigger registra horário, histórico e avisa o kanban)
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

      return { deliveryId: delivery.id, courierId: courier?.id ?? null, orders: orderIds.length };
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

  // ------------------------------------------------------------------- agora

  /** Situação dos entregadores da loja: livre ou em rota (com os pedidos) + resumo do dia. */
  now(user: AuthUser, storeId: string) {
    return this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select(['id', 'timezone']).where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const couriers = await this.availableCouriers(trx, storeId).execute();

      const open = await trx
        .selectFrom('deliveries as d')
        .innerJoin('deliveryOrders as dor', 'dor.deliveryId', 'd.id')
        .innerJoin('orders as o', 'o.id', 'dor.orderId')
        .select([
          'd.id as deliveryId',
          'd.courierId',
          'd.departedAt',
          'o.id as orderId',
          'o.number',
          'o.customerName',
          'o.deliveryAddress',
          'o.totalCents',
          'o.paymentMethod',
          'o.changeForCents',
          'o.isPaid',
          'dor.deliveredAt',
          'dor.stopSequence',
        ])
        .where('d.storeId', '=', storeId)
        .where('d.status', 'in', ['assigned', 'on_route'])
        .orderBy('d.departedAt')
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
            departedAt: stops[0].departedAt,
            orders: stops.map(({ deliveryId: _d, courierId: _c, departedAt: _p, ...s }) => s),
          };
        });
      };

      return {
        couriers: couriers.map((c) => {
          const t = today.find((x) => x.courierId === c.id);
          const routes = routesOf(c.id);
          return {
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
        // rotas despachadas sem entregador definido
        unassignedRoutes: routesOf(null),
      };
    });
  }

  // ------------------------------------------------------------------ acerto

  /**
   * Acerto por entregador num período (datas no fuso de cada loja):
   * pedidos entregues, taxa de entrega cobrada dos clientes e quanto pagar.
   */
  report(user: AuthUser, q: ReportQueryDto) {
    if (q.from > q.to) throw new BadRequestException('A data inicial é depois da final');
    return this.database.withTenant(user, async (trx) => {
      let query = trx
        .selectFrom('deliveryOrders as dor')
        .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
        .innerJoin('orders as o', 'o.id', 'dor.orderId')
        .innerJoin('stores as s', 's.id', 'd.storeId')
        .leftJoin('couriers as c', 'c.id', 'd.courierId')
        .select([
          'd.courierId',
          'c.name as courierName',
          'c.payType',
          'c.payValue',
          's.name as storeName',
          'o.id as orderId',
          'o.number',
          'o.customerName',
          'o.deliveryAddress',
          'o.deliveryFeeCents',
          'o.totalCents',
          'd.departedAt',
          'dor.deliveredAt',
          'dor.courierFeeCents',
          sql<string>`to_char(dor.delivered_at AT TIME ZONE s.timezone, 'YYYY-MM-DD')`.as('day'),
        ])
        .where('dor.deliveredAt', 'is not', null)
        .where(sql<boolean>`(dor.delivered_at AT TIME ZONE s.timezone)::date BETWEEN ${q.from}::date AND ${q.to}::date`)
        .orderBy('dor.deliveredAt');
      if (q.storeId) query = query.where('d.storeId', '=', q.storeId);
      const rows = await query.execute();

      const byCourier = new Map<string, typeof rows>();
      for (const r of rows) {
        const key = r.courierId ?? 'none';
        byCourier.set(key, [...(byCourier.get(key) ?? []), r]);
      }

      const couriers = [...byCourier.entries()].map(([key, list]) => {
        const first = list[0];
        const days = [...new Set(list.map((r) => r.day))].sort();
        const perDelivery = list.reduce((n, r) => n + r.courierFeeCents, 0);
        const dailyTotal = first.payType === 'daily' ? days.length * (first.payValue ?? 0) : 0;
        return {
          courierId: key === 'none' ? null : key,
          courierName: first.courierName ?? 'Sem entregador definido',
          payType: first.payType,
          payValue: first.payValue,
          deliveries: list.length,
          daysWorked: days.length,
          customerFeesCents: list.reduce((n, r) => n + r.deliveryFeeCents, 0),
          toPayCents: perDelivery + dailyTotal,
          lines: list.map(({ courierId: _c, courierName: _n, payType: _t, payValue: _v, ...l }) => l),
        };
      });
      couriers.sort((a, b) => b.deliveries - a.deliveries);
      return {
        from: q.from,
        to: q.to,
        totals: {
          deliveries: rows.length,
          customerFeesCents: couriers.reduce((n, c) => n + c.customerFeesCents, 0),
          toPayCents: couriers.reduce((n, c) => n + c.toPayCents, 0),
        },
        couriers,
      };
    });
  }
}
