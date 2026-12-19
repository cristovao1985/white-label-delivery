import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, type Trx } from '../db/database.service';
import type { PaymentMethod } from '../db/types';
import { OrdersService } from '../orders/orders.service';
import { startRouteTx } from '../deliveries/delivery-sync';
import { routeDepartedAt, routeStarted } from '../deliveries/route-state';
import { GeocoderService } from './geocoder.service';
import { optimizeTour, ROAD_FACTOR, tourKm, type Point } from './route-optimizer';

type Address = { street: string; number: string; complement?: string | null; reference?: string | null; neighborhood: string; city: string; zipCode?: string | null };

/** Link da comanda (QR) vale alguns dias; o da rota, um dia. */
const DELIVERY_LINK_TTL = '3d';
const ROUTE_LINK_TTL = '24h';

const lat = sql<number | null>`ST_Y(o.delivery_location::geometry)`;
const lng = sql<number | null>`ST_X(o.delivery_location::geometry)`;

interface LinkPayload {
  scope: 'delivery' | 'route';
  tid: string;
  oid?: string;
  did?: string;
}

@Injectable()
export class RoutingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly geocoder: GeocoderService,
    private readonly jwt: JwtService,
    private readonly orders: OrdersService,
  ) {}

  // ================================================================ painel

  /**
   * Monta a rota: localiza os endereços que ainda não têm coordenadas e devolve
   * as paradas na ordem mais curta (saindo da loja e voltando). Endereços não
   * localizados vão para o fim, na ordem em que vieram.
   */
  async plan(user: AuthUser, storeId: string, orderIds: string[]) {
    const ids = [...new Set(orderIds)];
    const { store, orders } = await this.database.withTenant(user, async (trx) => {
      const store = await this.storePoint(trx, storeId);
      const orders = await trx
        .selectFrom('orders as o')
        .select(['o.id', 'o.number', 'o.customerName', 'o.deliveryAddress', 'o.deliveryLocationSource', 'o.type', lat.as('lat'), lng.as('lng')])
        .where('o.id', 'in', ids)
        .where('o.storeId', '=', storeId)
        .execute();
      if (orders.length !== ids.length) throw new BadRequestException('Pedido não encontrado nesta loja');
      return { store, orders };
    });

    // localiza fora da transação (pode levar alguns segundos no OpenStreetMap)
    const found: { id: string; lat: number; lng: number; source: string }[] = [];
    for (const o of orders) {
      if (o.lat != null || o.type !== 'delivery' || !o.deliveryAddress) continue;
      const a = o.deliveryAddress as Address;
      const r = await this.geocoder.locate({ ...a, state: store.state, zipCode: a.zipCode ?? null }, store);
      if (!r) continue;
      Object.assign(o, { lat: r.lat, lng: r.lng, deliveryLocationSource: r.source });
      found.push({ id: o.id, ...r });
    }
    if (found.length) {
      await this.database.withTenant(user, async (trx) => {
        for (const f of found) {
          await trx
            .updateTable('orders')
            .set({ deliveryLocation: sql`ST_SetSRID(ST_MakePoint(${f.lng}, ${f.lat}), 4326)::geography`, deliveryLocationSource: f.source })
            .where('id', '=', f.id)
            .where('deliveryLocation', 'is', null)
            .execute();
        }
      });
    }

    // na ordem pedida (para os não localizados manterem a ordem de quem montou)
    const byId = new Map(orders.map((o) => [o.id, o]));
    const inOrder = ids.map((id) => byId.get(id)!);
    const located = inOrder.filter((o) => o.lat != null);
    const missing = inOrder.filter((o) => o.lat == null);
    const points = located.map((o) => ({ lat: o.lat!, lng: o.lng! }));
    const order = optimizeTour(store, points);
    const sorted = [...order.map((i) => located[i]), ...missing];

    const km = (roundTrip: boolean) => Math.round(tourKm(store, order.map((i) => points[i]), roundTrip) * ROAD_FACTOR * 10) / 10;
    // comparação com a ordem original, para mostrar quanto a otimização economizou
    const originalKm = Math.round(tourKm(store, points, true) * ROAD_FACTOR * 10) / 10;

    return {
      store: { lat: store.lat, lng: store.lng },
      stops: sorted.map((o) => ({
        orderId: o.id,
        number: o.number,
        customerName: o.customerName,
        deliveryAddress: o.deliveryAddress as Address | null,
        lat: o.lat,
        lng: o.lng,
        locationSource: o.deliveryLocationSource as 'geocoded' | 'approximate' | 'manual' | 'gps' | null,
      })),
      distanceKm: km(false),
      roundTripKm: km(true),
      originalRoundTripKm: originalKm,
    };
  }

  /** Corrige a localização do endereço (link do Google Maps colado no painel). */
  async setLocation(user: AuthUser, orderId: string, point: Point) {
    await this.database.withTenant(user, async (trx) => {
      const r = await trx
        .updateTable('orders')
        .set({ deliveryLocation: sql`ST_SetSRID(ST_MakePoint(${point.lng}, ${point.lat}), 4326)::geography`, deliveryLocationSource: 'manual' })
        .where('id', '=', orderId)
        .where('type', '=', 'delivery')
        .executeTakeFirst();
      if (!r.numUpdatedRows) throw new NotFoundException('Pedido de entrega não encontrado');
    });
    return { ok: true };
  }

  /** Link da comanda impressa (QR): dados da entrega + abrir no mapa. */
  async deliveryLink(user: AuthUser, orderId: string) {
    const o = await this.database.withTenant(user, (trx) => trx.selectFrom('orders').select(['id', 'type']).where('id', '=', orderId).executeTakeFirst());
    if (!o) throw new NotFoundException('Pedido não encontrado');
    if (o.type !== 'delivery') throw new BadRequestException('O pedido não é de entrega');
    const token = await this.jwt.signAsync({ scope: 'delivery', tid: user.tenantId, oid: orderId } satisfies LinkPayload, { expiresIn: DELIVERY_LINK_TTL });
    return { token };
  }

  /** Link da rota para mandar ao entregador (WhatsApp). */
  async routeLink(user: AuthUser, deliveryId: string) {
    const d = await this.database.withTenant(user, (trx) => trx.selectFrom('deliveries').select('id').where('id', '=', deliveryId).executeTakeFirst());
    if (!d) throw new NotFoundException('Rota não encontrada');
    const token = await this.jwt.signAsync({ scope: 'route', tid: user.tenantId, did: deliveryId } satisfies LinkPayload, { expiresIn: ROUTE_LINK_TTL });
    return { token };
  }

  // ============================================================ entregador

  /** Página aberta pelo QR da comanda. */
  async publicDelivery(token: string) {
    const p = await this.verify(token, 'delivery');
    return this.database.withTenant({ tenantId: p.tid }, async (trx) => {
      const stops = await this.stops(trx, { orderId: p.oid! });
      if (!stops.length) throw new NotFoundException('Pedido não encontrado');
      const store = await this.storeInfo(trx, stops[0].storeId);
      const route = await trx
        .selectFrom('deliveryOrders as dor')
        .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
        .select(['d.id', routeStarted('d').as('started')])
        .where('dor.orderId', '=', p.oid!)
        .where('d.status', 'in', ['assigned', 'on_route'])
        .executeTakeFirst();
      return { store, stop: stops[0], route: route ? { id: route.id, started: route.started } : null };
    });
  }

  /** Página da rota do entregador: todas as paradas, na ordem. */
  async publicRoute(token: string) {
    const p = await this.verify(token, 'route');
    return this.database.withTenant({ tenantId: p.tid }, async (trx) => {
      const route = await trx
        .selectFrom('deliveries as d')
        .leftJoin('couriers as c', 'c.id', 'd.courierId')
        .select(['d.id', 'd.storeId', 'd.status', routeStarted('d').as('started'), routeDepartedAt('d').as('departedAt'), 'c.name as courierName'])
        .where('d.id', '=', p.did!)
        .executeTakeFirst();
      if (!route) throw new NotFoundException('Rota não encontrada');
      const stops = await this.stops(trx, { deliveryId: route.id });
      const store = await this.storeInfo(trx, route.storeId);
      return { store, route: { id: route.id, status: route.status, started: route.started, departedAt: route.departedAt, courierName: route.courierName }, stops };
    });
  }

  /** "Iniciar rota" na página do entregador (link da rota ou QR de um pedido dela). */
  async startFromLink(token: string) {
    const p = await this.verify(token);
    return this.database.withTenant({ tenantId: p.tid }, async (trx) => {
      let deliveryId = p.did;
      if (p.scope === 'delivery') {
        const r = await trx
          .selectFrom('deliveryOrders as dor')
          .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
          .select('d.id')
          .where('dor.orderId', '=', p.oid!)
          .where('d.status', 'in', ['assigned', 'on_route'])
          .executeTakeFirst();
        if (!r) throw new NotFoundException('Este pedido não está numa rota em andamento');
        deliveryId = r.id;
      }
      return startRouteTx(trx, deliveryId!);
    });
  }

  /**
   * Posição do entregador (página da rota aberta, a cada 2 min). Guarda só a última, e só enquanto a rota
   * está em andamento: com a rota concluída, responde active: false e a página para de enviar.
   */
  async savePosition(token: string, latitude: number, longitude: number, accuracy?: number) {
    const p = await this.verify(token);
    return this.database.withTenant({ tenantId: p.tid }, async (trx) => {
      let deliveryId = p.did;
      if (p.scope === 'delivery') {
        const r = await trx
          .selectFrom('deliveryOrders as dor')
          .innerJoin('deliveries as d', 'd.id', 'dor.deliveryId')
          .select('d.id')
          .where('dor.orderId', '=', p.oid!)
          .where('d.status', 'in', ['assigned', 'on_route'])
          .executeTakeFirst();
        if (!r) return { active: false };
        deliveryId = r.id;
      }
      const res = await trx
        .updateTable('deliveries')
        .set({
          courierLat: latitude,
          courierLng: longitude,
          courierAccuracyM: accuracy != null ? Math.round(accuracy) : null,
          courierSeenAt: sql<Date>`now()`,
        })
        .where('id', '=', deliveryId!)
        .where('status', 'in', ['assigned', 'on_route'])
        .executeTakeFirst();
      return { active: Number(res.numUpdatedRows) > 0 };
    });
  }

  /** "Entreguei" na página do entregador: conclui o pedido como no kanban. */
  async markDelivered(token: string, orderId: string, paymentMethod?: PaymentMethod) {
    const p = await this.verify(token);
    if (p.scope === 'delivery' && p.oid !== orderId) throw new UnauthorizedException('Link inválido para este pedido');
    const order = await this.database.withTenant({ tenantId: p.tid }, async (trx) => {
      let qb = trx.selectFrom('orders as o').select(['o.id', 'o.status', 'o.type']).where('o.id', '=', orderId);
      if (p.scope === 'route') qb = qb.innerJoin('deliveryOrders as dor', 'dor.orderId', 'o.id').where('dor.deliveryId', '=', p.did!);
      return qb.executeTakeFirst();
    });
    if (!order) throw new NotFoundException('Pedido não está nesta rota');
    if (order.status === 'completed') return { ok: true, status: 'completed' };
    if (order.status !== 'dispatch') throw new BadRequestException('O pedido ainda não saiu para entrega (ou foi cancelado). Fale com a loja.');
    // atendente "sem usuário": o histórico mostra a mudança sem nome (feita pelo link do entregador)
    // entregue = recebido: marca pago (com a forma que o entregador informou, se a loja não definiu)
    await this.orders.setStatus({ tenantId: p.tid, userId: '', role: 'attendant' }, orderId, 'completed', undefined, { paymentMethod });
    return { ok: true, status: 'completed' };
  }

  // ============================================================== internos

  private async verify(token: string, scope?: LinkPayload['scope']) {
    let p: LinkPayload;
    try {
      p = await this.jwt.verifyAsync<LinkPayload>(token);
    } catch {
      throw new UnauthorizedException('Link expirado ou inválido. Peça um novo à loja.');
    }
    if ((p.scope !== 'delivery' && p.scope !== 'route') || (scope && p.scope !== scope) || !p.tid) throw new UnauthorizedException('Link inválido');
    return p;
  }

  private async storePoint(trx: Trx, storeId: string) {
    const s = await trx
      .selectFrom('stores')
      .select(['id', 'state', sql<number>`ST_Y(location::geometry)`.as('lat'), sql<number>`ST_X(location::geometry)`.as('lng')])
      .where('id', '=', storeId)
      .executeTakeFirst();
    if (!s) throw new NotFoundException('Loja não encontrada');
    return s;
  }

  private async storeInfo(trx: Trx, storeId: string) {
    const s = await trx
      .selectFrom('stores as s')
      .leftJoin('tenantBranding as b', 'b.tenantId', 's.tenantId')
      .select([
        's.name',
        's.phone',
        's.street',
        's.number',
        's.neighborhood',
        's.city',
        's.state',
        sql<number>`ST_Y(s.location::geometry)`.as('lat'),
        sql<number>`ST_X(s.location::geometry)`.as('lng'),
        'b.displayName',
        'b.logoUrl',
        'b.primaryColor',
      ])
      .where('s.id', '=', storeId)
      .executeTakeFirstOrThrow();
    return s;
  }

  private async stops(trx: Trx, by: { orderId: string } | { deliveryId: string }) {
    let qb = trx
      .selectFrom('orders as o')
      .leftJoin('deliveryOrders as dor', 'dor.orderId', 'o.id')
      .select([
        'o.id as orderId',
        'o.storeId',
        'o.number',
        'o.status',
        'o.customerName',
        'o.customerPhone',
        'o.deliveryAddress',
        'o.notes',
        'o.totalCents',
        'o.deliveryFeeCents',
        'o.paymentMethod',
        'o.paymentBrand',
        'o.changeForCents',
        'o.isPaid',
        'o.deliveryLocationSource as locationSource',
        'dor.deliveredAt',
        lat.as('lat'),
        lng.as('lng'),
      ])
      .where('o.type', '=', 'delivery');
    qb = 'orderId' in by ? qb.where('o.id', '=', by.orderId) : qb.where('dor.deliveryId', '=', by.deliveryId).orderBy('dor.stopSequence');
    const stops = await qb.execute();
    return this.withItems(trx, stops);
  }

  /** Itens de cada parada (sem preços): o entregador confere o que leva, mesmo sem a comanda impressa. */
  private async withItems<T extends { orderId: string }>(trx: Trx, stops: T[]) {
    if (!stops.length) return [];
    const items = await trx
      .selectFrom('orderItems')
      .select(['id', 'orderId', 'name', 'quantity', 'soldByWeight', 'notes'])
      .where(
        'orderId',
        'in',
        stops.map((s) => s.orderId),
      )
      .orderBy('id')
      .execute();
    const options = items.length
      ? await trx
          .selectFrom('orderItemOptions')
          .select(['orderItemId', 'groupName', 'name', 'quantity'])
          .where(
            'orderItemId',
            'in',
            items.map((i) => i.id),
          )
          .execute()
      : [];
    return stops.map((s) => ({
      ...s,
      items: items
        .filter((i) => i.orderId === s.orderId)
        .map((i) => ({
          name: i.name,
          quantity: i.quantity,
          notes: i.notes,
          options: options.filter((x) => x.orderItemId === i.id).map(({ orderItemId: _i, ...x }) => x),
        })),
    }));
  }
}
