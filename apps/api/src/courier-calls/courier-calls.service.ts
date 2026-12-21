import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import { feeForOrder } from '../deliveries/deliveries.service';
import { PushService } from '../push/push.module';

/** Tempo para aceitar ou recusar a chamada. */
export const RING_SECONDS = 60;
/** "Cheguei na loja" vale até esta distância da loja (mais a margem do GPS). */
export const ARRIVE_RADIUS_M = 150;
/** GPS pior que isso não serve para conferir a chegada. */
const MAX_ACCURACY_M = 300;
const SWEEP_MS = 5_000;

const OPEN = ['ringing', 'accepted'] as const;

type Call = {
  id: string;
  storeId: string;
  courierId: string;
  chainId: string;
  auto: boolean;
  status: string;
  orderIds: string[];
  createdBy: string | null;
};

/** Distância em metros entre dois pontos (fórmula de haversine). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

/**
 * Fila de entregadores na loja (ordem de chegada) e chamada pelo app:
 * a loja chama, o primeiro da fila recebe o aviso e tem 1 minuto para aceitar ou recusar.
 * Recusou: a vez passa para o próximo e ele mantém o lugar. Não respondeu: vai para o fim da fila.
 */
@Injectable()
export class CourierCallsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CourierCallsService.name);
  private timer?: NodeJS.Timeout;
  private sweeping = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.sweep(), SWEEP_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Chamadas sem resposta: fim da fila e, se foi pela fila, chama o próximo. */
  async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const { rows } = await sql<{ id: string; tenantId: string }>`SELECT id, tenant_id AS "tenantId" FROM expire_courier_calls()`.execute(this.database.db);
      for (const r of rows) {
        try {
          await this.afterMiss(r.tenantId, r.id, 'expired');
        } catch (e) {
          this.logger.warn(`Chamada ${r.id}: ${(e as Error).message}`);
        }
      }
    } catch (e) {
      this.logger.warn(`Falha ao conferir chamadas: ${(e as Error).message}`);
    } finally {
      this.sweeping = false;
    }
  }

  // ------------------------------------------------------------------ loja

  /** A loja marca a chegada (entregador sem app ou sem GPS). Já estava na fila desta loja: mantém o lugar. */
  arriveByStore(user: AuthUser, storeId: string, courierId: string) {
    return this.database.withTenant(user, async (trx) => {
      await this.courierForStore(trx, storeId, courierId);
      await this.assertNoRoute(trx, courierId);
      await this.enqueue(trx, user.tenantId, storeId, courierId, 'panel', user.userId || null);
      return { ok: true };
    });
  }

  leaveByStore(user: AuthUser, storeId: string, courierId: string) {
    return this.database.withTenant(user, async (trx) => {
      await trx.deleteFrom('courierQueue').where('courierId', '=', courierId).where('storeId', '=', storeId).execute();
      return { ok: true };
    });
  }

  /** Chama o entregador escolhido ou, sem escolha, o primeiro da fila que usa o app. */
  async call(user: AuthUser, storeId: string, dto: { courierId?: string; orderIds?: string[] }) {
    await this.sweep();
    const created = await this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const orderIds = await this.validOrders(trx, storeId, dto.orderIds ?? []);
      let courierId = dto.courierId;
      if (courierId) {
        const c = await this.courierForStore(trx, storeId, courierId);
        if (!(await this.accountOf(user.tenantId, courierId))) {
          throw new BadRequestException(`${c.name.split(' ')[0]} não usa o app de entregador. Chame pelo WhatsApp.`);
        }
        await this.assertNoRoute(trx, courierId);
      } else {
        courierId = (await this.nextInQueue(trx, user.tenantId, storeId, []))?.courierId;
        if (!courierId) throw new ConflictException('Ninguém com o app na fila da loja. Chame quem está voltando ou pelo WhatsApp.');
      }
      return this.insertCall(trx, user.tenantId, storeId, courierId, { chainId: randomUUID(), auto: !dto.courierId, orderIds, createdBy: user.userId || null });
    });
    await this.notify(user.tenantId, created.id);
    return { id: created.id, courierId: created.courierId };
  }

  cancel(user: AuthUser, callId: string) {
    return this.database.withTenant(user, async (trx) => {
      const r = await trx
        .updateTable('courierCalls')
        .set({ status: 'cancelled', answeredAt: sql<Date>`coalesce(answered_at, now())` })
        .where('id', '=', callId)
        .where('status', 'in', [...OPEN])
        .executeTakeFirst();
      if (!r.numUpdatedRows) throw new BadRequestException('Esta chamada já terminou');
      return { ok: true };
    });
  }

  // ------------------------------------------------------------------ app do entregador

  /** Situação em cada loja: na fila (posição), em rota, chamada aberta. */
  async work(accountId: string) {
    const links = await this.activeLinks(accountId);
    return Promise.all(
      links.map((l) =>
        this.database.withTenant({ tenantId: l.tenantId }, async (trx) => {
          const courierId = l.courierId;
          const [queue, routes, call, stores] = await Promise.all([
            trx.selectFrom('courierQueue').select(['storeId', 'arrivedAt', 'source']).where('courierId', '=', courierId).executeTakeFirst(),
            trx
              .selectFrom('deliveries')
              .select(sql<number>`count(*)::int`.as('n'))
              .where('courierId', '=', courierId)
              .where('status', 'in', ['assigned', 'on_route'])
              .executeTakeFirstOrThrow(),
            trx
              .selectFrom('courierCalls')
              .select(['id', 'storeId', 'status', 'expiresAt', 'orderIds', 'createdAt', sql<number>`greatest(0, ceil(extract(epoch from expires_at - now())))::int`.as('secondsLeft')])
              .where('courierId', '=', courierId)
              .where('status', 'in', [...OPEN])
              .executeTakeFirst(),
            this.storesOf(trx, courierId),
          ]);
          let position: number | null = null;
          if (queue) {
            const ahead = await trx
              .selectFrom('courierQueue')
              .select(sql<number>`count(*)::int`.as('n'))
              .where('storeId', '=', queue.storeId)
              .where('arrivedAt', '<', queue.arrivedAt)
              .executeTakeFirstOrThrow();
            position = ahead.n + 1;
          }
          const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? '';
          return {
            tenantId: l.tenantId,
            stores: stores.map((s) => ({ id: s.id, name: s.name })),
            queue: queue ? { storeId: queue.storeId, storeName: storeName(queue.storeId), arrivedAt: queue.arrivedAt, position } : null,
            onRoute: routes.n > 0,
            call: call
              ? {
                  id: call.id,
                  storeId: call.storeId,
                  storeName: storeName(call.storeId),
                  status: call.status,
                  expiresAt: call.expiresAt,
                  secondsLeft: call.secondsLeft,
                  ...(await this.callSummary(trx, courierId, call.orderIds)),
                }
              : null,
          };
        }),
      ),
    );
  }

  /** "Cheguei na loja": confere a distância da loja mais próxima que ele atende e entra no fim da fila. */
  async arrive(accountId: string, tenantId: string, at: { lat: number; lng: number; accuracyM?: number | null }) {
    const link = await this.linkOrFail(accountId, tenantId);
    if (at.accuracyM != null && at.accuracyM > MAX_ACCURACY_M) {
      throw new BadRequestException(`O GPS está impreciso agora (${Math.round(at.accuracyM)} m). Espere uns segundos ao ar livre e tente de novo, ou peça para a loja marcar sua chegada.`);
    }
    const res = await this.database.withTenant({ tenantId }, async (trx) => {
      await this.assertNoRoute(trx, link.courierId);
      const stores = (await this.storesOf(trx, link.courierId)).filter((s) => s.lat != null && s.lng != null);
      if (!stores.length) throw new BadRequestException('A loja ainda não tem o endereço no mapa. Peça para ela marcar sua chegada no painel.');
      const near = stores.map((s) => ({ ...s, m: distanceM(at, { lat: s.lat!, lng: s.lng! }) })).sort((a, b) => a.m - b.m)[0];
      const margin = Math.min(at.accuracyM ?? 0, 100);
      if (near.m > ARRIVE_RADIUS_M + margin) {
        const km = near.m >= 1000 ? `${(near.m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(near.m)} m`;
        throw new BadRequestException(`Você está a ${km} de ${near.name}. Toque em "Cheguei" quando estiver na loja.`);
      }
      await this.enqueue(trx, tenantId, near.id, link.courierId, 'app', null);
      return { storeId: near.id, storeName: near.name };
    });
    // chegou nesta loja: sai da fila das outras empresas em que trabalha
    for (const other of (await this.activeLinks(accountId)).filter((l) => l.tenantId !== tenantId)) {
      await this.database.withTenant({ tenantId: other.tenantId }, (trx) => trx.deleteFrom('courierQueue').where('courierId', '=', other.courierId).execute());
    }
    return res;
  }

  async leave(accountId: string, tenantId: string) {
    const link = await this.linkOrFail(accountId, tenantId);
    await this.database.withTenant({ tenantId }, (trx) => trx.deleteFrom('courierQueue').where('courierId', '=', link.courierId).execute());
    return { ok: true };
  }

  /** Aceita ou recusa. Recusou: mantém o lugar na fila e, se foi pela fila, a chamada vai para o próximo. */
  async answer(accountId: string, tenantId: string, callId: string, accept: boolean) {
    const link = await this.linkOrFail(accountId, tenantId);
    const result = await this.database.withTenant({ tenantId }, async (trx) => {
      const call = await trx
        .selectFrom('courierCalls')
        .select(['id', 'status', sql<boolean>`expires_at <= now()`.as('late')])
        .where('id', '=', callId)
        .where('courierId', '=', link.courierId)
        .forUpdate()
        .executeTakeFirst();
      if (!call) throw new NotFoundException('Chamada não encontrada');
      if (call.status !== 'ringing') {
        throw new BadRequestException(call.status === 'cancelled' ? 'A loja cancelou esta chamada.' : 'Esta chamada já terminou.');
      }
      if (call.late) throw new BadRequestException('O tempo para responder acabou e a chamada passou para outro entregador.');
      await trx
        .updateTable('courierCalls')
        .set({ status: accept ? 'accepted' : 'refused', answeredAt: sql<Date>`now()` })
        .where('id', '=', callId)
        .execute();
      return { ok: true };
    });
    if (!accept) await this.afterMiss(tenantId, callId, 'refused');
    return result;
  }

  // ------------------------------------------------------------------ por dentro

  /** Recusou ou não respondeu: quem não respondeu vai para o fim da fila; chamada pela fila passa para o próximo. */
  private async afterMiss(tenantId: string, callId: string, why: 'expired' | 'refused') {
    const next = await this.database.withTenant({ tenantId }, async (trx) => {
      const call = await trx
        .selectFrom('courierCalls')
        .select(['id', 'storeId', 'courierId', 'chainId', 'auto', 'status', 'orderIds', 'createdBy'])
        .where('id', '=', callId)
        .executeTakeFirst();
      if (!call) return null;
      if (why === 'expired') {
        await trx.updateTable('courierQueue').set({ arrivedAt: sql<Date>`now()` }).where('courierId', '=', call.courierId).execute();
      }
      if (!call.auto) return null;
      // a loja cancelou ou alguém já aceitou nesta chamada
      const settled = await trx.selectFrom('courierCalls').select('id').where('chainId', '=', call.chainId).where('status', 'in', ['accepted', 'cancelled', 'done', 'ringing']).executeTakeFirst();
      if (settled) return null;
      const tried = await trx.selectFrom('courierCalls').select('courierId').where('chainId', '=', call.chainId).execute();
      const target = await this.nextInQueue(trx, tenantId, call.storeId, tried.map((t) => t.courierId));
      if (!target) return null;
      return this.insertCall(trx, tenantId, call.storeId, target.courierId, call as Call);
    });
    if (next) await this.notify(tenantId, next.id);
  }

  private async insertCall(trx: Trx, tenantId: string, storeId: string, courierId: string, from: Pick<Call, 'chainId' | 'auto' | 'orderIds' | 'createdBy'>) {
    try {
      return await trx
        .insertInto('courierCalls')
        .values({
          tenantId,
          storeId,
          courierId,
          chainId: from.chainId,
          auto: from.auto,
          orderIds: from.orderIds,
          createdBy: from.createdBy,
          expiresAt: sql<Date>`now() + make_interval(secs => ${RING_SECONDS})`,
        })
        .returning(['id', 'courierId'])
        .executeTakeFirstOrThrow();
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new ConflictException('Este entregador já tem uma chamada aberta.');
      throw e;
    }
  }

  /** Primeiro da fila que usa o app e não tem chamada aberta (fora os que já foram chamados nesta vez). */
  private async nextInQueue(trx: Trx, tenantId: string, storeId: string, skip: string[]) {
    const rows = await trx
      .selectFrom('courierQueue as q')
      .innerJoin('couriers as c', 'c.id', 'q.courierId')
      .select(['q.courierId'])
      .where('q.storeId', '=', storeId)
      .where('c.isActive', '=', true)
      .where((eb) => eb.not(eb.exists(eb.selectFrom('courierCalls as k').select('k.id').whereRef('k.courierId', '=', 'q.courierId').where('k.status', 'in', [...OPEN]))))
      .orderBy('q.arrivedAt')
      .execute();
    for (const r of rows) {
      if (skip.includes(r.courierId)) continue;
      if (await this.accountOf(tenantId, r.courierId)) return r;
    }
    return null;
  }

  private async enqueue(trx: Trx, tenantId: string, storeId: string, courierId: string, source: 'app' | 'panel', markedBy: string | null) {
    await trx
      .insertInto('courierQueue')
      .values({ tenantId, storeId, courierId, source, markedBy })
      .onConflict((oc) =>
        oc
          .column('courierId')
          .doUpdateSet({ storeId, source, markedBy, arrivedAt: sql<Date>`now()` })
          // já na fila desta loja: mantém o lugar
          .where('courierQueue.storeId', '!=', storeId),
      )
      .execute();
  }

  private async courierForStore(trx: Trx, storeId: string, courierId: string) {
    const c = await trx
      .selectFrom('couriers as c')
      .select(['c.id', 'c.name', 'c.isActive'])
      .where('c.id', '=', courierId)
      .where((eb) =>
        eb.or([
          eb.not(eb.exists(eb.selectFrom('courierStores as cs').select('cs.storeId').whereRef('cs.courierId', '=', 'c.id'))),
          eb.exists(eb.selectFrom('courierStores as cs').select('cs.storeId').whereRef('cs.courierId', '=', 'c.id').where('cs.storeId', '=', storeId)),
        ]),
      )
      .executeTakeFirst();
    if (!c) throw new NotFoundException('Entregador não encontrado nesta loja');
    if (!c.isActive) throw new BadRequestException('Este entregador está desativado');
    return c;
  }

  private async assertNoRoute(trx: Trx, courierId: string) {
    const open = await trx.selectFrom('deliveries').select('id').where('courierId', '=', courierId).where('status', 'in', ['assigned', 'on_route']).executeTakeFirst();
    if (open) throw new BadRequestException('Ainda há entregas em andamento. Conclua as entregas da rota antes.');
  }

  /** Lojas que o entregador atende (sem loja vinculada = todas), com o ponto no mapa. */
  private storesOf(trx: Trx, courierId: string) {
    return trx
      .selectFrom('stores as s')
      .select(['s.id', 's.name', sql<number | null>`ST_Y(s.location::geometry)`.as('lat'), sql<number | null>`ST_X(s.location::geometry)`.as('lng')])
      .where('s.isActive', '=', true)
      .where((eb) =>
        eb.or([
          eb.not(eb.exists(eb.selectFrom('courierStores as cs').select('cs.storeId').where('cs.courierId', '=', courierId))),
          eb.exists(eb.selectFrom('courierStores as cs').select('cs.storeId').where('cs.courierId', '=', courierId).whereRef('cs.storeId', '=', 's.id')),
        ]),
      )
      .orderBy('s.name')
      .execute();
  }

  private async validOrders(trx: Trx, storeId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const rows = await trx.selectFrom('orders').select(['id', 'number', 'type', 'status']).where('id', 'in', unique).where('storeId', '=', storeId).execute();
    if (rows.length !== unique.length) throw new BadRequestException('Pedido não encontrado nesta loja');
    for (const o of rows) {
      if (o.type !== 'delivery') throw new BadRequestException(`O pedido #${o.number} não é de entrega`);
      if (o.status === 'completed' || o.status === 'cancelled') throw new BadRequestException(`O pedido #${o.number} já foi finalizado`);
    }
    return unique;
  }

  /** O que aparece na chamada: quantos pedidos, bairros e quanto ele ganha (pela regra dele). */
  private async callSummary(trx: Trx, courierId: string, orderIds: string[]) {
    if (!orderIds.length) return { orders: 0, neighborhoods: [] as string[], feeCents: null as number | null };
    const [courier, rows] = await Promise.all([
      trx.selectFrom('couriers').select(['payType', 'payValue']).where('id', '=', courierId).executeTakeFirst(),
      trx.selectFrom('orders').select(['id', 'deliveryFeeCents', 'deliveryAddress']).where('id', 'in', orderIds).execute(),
    ]);
    // na ordem em que a loja escolheu
    const orders = rows.sort((a, b) => orderIds.indexOf(a.id) - orderIds.indexOf(b.id));
    const neighborhoods = [...new Set(orders.map((o) => (o.deliveryAddress as { neighborhood?: string } | null)?.neighborhood?.trim()).filter((n): n is string => !!n))];
    const feeCents = courier && courier.payType !== 'daily' ? orders.reduce((n, o) => n + feeForOrder(courier, o.deliveryFeeCents), 0) : null;
    return { orders: orders.length, neighborhoods, feeCents };
  }

  /** Conta do app ligada a este cadastro (com acesso ativo). */
  private async accountOf(tenantId: string, courierId: string) {
    const l = await this.database.db
      .selectFrom('courierLinks')
      .select('accountId')
      .where('tenantId', '=', tenantId)
      .where('courierId', '=', courierId)
      .where('status', '=', 'active')
      .executeTakeFirst();
    return l?.accountId ?? null;
  }

  private async activeLinks(accountId: string) {
    const rows = await this.database.db
      .selectFrom('courierLinks')
      .select(['tenantId', 'courierId'])
      .where('accountId', '=', accountId)
      .where('status', '=', 'active')
      .where('courierId', 'is not', null)
      .execute();
    return rows as { tenantId: string; courierId: string }[];
  }

  private async linkOrFail(accountId: string, tenantId: string) {
    const link = (await this.activeLinks(accountId)).find((l) => l.tenantId === tenantId);
    if (!link) throw new ForbiddenException('A loja ainda não liberou seu acesso');
    return link;
  }

  /** Aviso no celular do entregador chamado. */
  private async notify(tenantId: string, callId: string) {
    try {
      const info = await this.database.withTenant({ tenantId }, async (trx) => {
        const call = await trx
          .selectFrom('courierCalls as k')
          .innerJoin('stores as s', 's.id', 'k.storeId')
          .select(['k.id', 'k.courierId', 'k.orderIds', 's.name as storeName'])
          .where('k.id', '=', callId)
          .where('k.status', '=', 'ringing')
          .executeTakeFirst();
        if (!call) return null;
        return { call, summary: await this.callSummary(trx, call.courierId, call.orderIds) };
      });
      if (!info) return;
      const accountId = await this.accountOf(tenantId, info.call.courierId);
      if (!accountId) return;
      const s = info.summary;
      const parts = [
        s.orders ? `${s.orders} ${s.orders === 1 ? 'pedido' : 'pedidos'}` : 'Pedido pronto para buscar',
        s.neighborhoods.length ? s.neighborhoods.slice(0, 3).join(', ') : null,
        s.feeCents ? `você ganha R$ ${(s.feeCents / 100).toFixed(2).replace('.', ',')}` : null,
      ].filter(Boolean);
      await this.push.sendToCourier(accountId, {
        title: `${info.call.storeName} está te chamando`,
        body: `${parts.join(' · ')}. Toque para aceitar ou recusar (1 minuto).`,
        tag: `chamada-${info.call.id}`,
        url: '/entregador',
        call: true,
      });
    } catch (e) {
      this.logger.warn(`Aviso da chamada ${callId}: ${(e as Error).message}`);
    }
  }
}
