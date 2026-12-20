import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { saveCustomer } from '../common/customers';
import { DatabaseService, Trx } from '../db/database.service';
import type { PaymentMethod } from '../db/types';
import { isVoucher } from '../common/voucher';
import { assertIntegrationEnabled, integrationEnabled } from '../common/integration-access';
import { syncDeliveryOnStatus } from '../deliveries/delivery-sync';
import { QueroClient, QueroError, cancelCodeFor, type QueroEnvironment, type QueroEvent, type QueroMoney, type QueroOrder } from './quero.client';

const POLL_MS = 30_000;
const SYNC_MS = 10_000;
const MAX_ATTEMPTS = 10;
/** pedido em aberto: de quanto em quanto tempo confere a etapa na Quero, e quantos por rodada */
const CHECK_MS = 5 * 60_000;
const CHECK_LIMIT = 5;
// chaves dos locks de "só um servidor faz isto por vez"
const LOCK_POLL = 74_031_001;
const LOCK_SYNC = 74_031_002;

type Integration = {
  id: string;
  tenantId: string;
  storeId: string;
  environment: string;
  placeId: string;
  token: string;
  autoAccept: boolean;
};

const STEP = { placed: 0, preparing: 1, dispatch: 2, completed: 3, cancelled: -1 } as const;

/** Última etapa do pedido na Quero -> a mesma régua de STEP. */
const QUERO_STEP: Record<string, number> = { CREATED: 0, CONFIRMED: 1, READY_FOR_PICKUP: 2, DISPATCHED: 2, DELIVERED: 3, CONCLUDED: 3, CANCELLED: -1 };

/** Reais (número ou { value }) -> centavos. */
const cents = (m: QueroMoney | number | null | undefined) => Math.round(Number(typeof m === 'object' && m ? m.value : (m ?? 0)) * 100) || 0;
const clip = (s: string | null | undefined, n: number) => (s ?? '').trim().slice(0, n) || null;

/** Mensagem curta para guardar/mostrar. */
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** A Quero diz que o pedido foi cancelado lá. */
class QueroCancelled extends Error {}

@Injectable()
export class QueroService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Quero');
  private timers: NodeJS.Timeout[] = [];
  private busy = { poll: false, sync: false };
  /** pedido -> última conferência da etapa na Quero */
  private checked = new Map<string, number>();

  constructor(private readonly database: DatabaseService) {}

  private db() {
    return this.database.db;
  }

  onModuleInit() {
    if (process.env.QUERO_WORKER === 'off') return;
    this.timers.push(setInterval(() => void this.tick('poll'), POLL_MS));
    this.timers.push(setInterval(() => void this.tick('sync'), SYNC_MS));
  }

  onModuleDestroy() {
    this.timers.forEach(clearInterval);
  }

  private client(i: Pick<Integration, 'environment' | 'placeId' | 'token'>) {
    return new QueroClient(i.environment as QueroEnvironment, i.placeId, i.token);
  }

  /** Um servidor por vez (lock do Postgres) e sem sobrepor a rodada anterior. */
  private async tick(kind: 'poll' | 'sync') {
    if (this.busy[kind]) return;
    this.busy[kind] = true;
    try {
      await this.db()
        .transaction()
        .execute(async (trx) => {
          const { rows } = await sql<{ ok: boolean }>`SELECT pg_try_advisory_xact_lock(${kind === 'poll' ? LOCK_POLL : LOCK_SYNC}) AS ok`.execute(trx);
          if (!rows[0]?.ok) return;
          if (kind === 'poll') await this.pollAll();
          else await this.syncDue();
        });
    } catch (e) {
      this.logger.error(`Rodada de ${kind} falhou: ${errText(e)}`);
    } finally {
      this.busy[kind] = false;
    }
  }

  // ------------------------------------------------------------------ pedidos chegando

  async pollAll() {
    const list = await this.db()
      .selectFrom('queroIntegrations as i')
      // só lojas com a Quero liberada pela plataforma
      .innerJoin('storeIntegrationAccess as a', (j) => j.onRef('a.storeId', '=', 'i.storeId').on('a.quero', '=', true))
      .select(['i.id', 'i.tenantId', 'i.storeId', 'i.environment', 'i.placeId', 'i.token', 'i.autoAccept'])
      .where('i.isActive', '=', true)
      .execute();
    for (const i of list) await this.pollOne(i);
  }

  /** Lê os eventos de uma loja, trata cada um e confirma o recebimento dos que deram certo. */
  async pollOne(i: Integration) {
    const client = this.client(i);
    const now = new Date();
    try {
      const events = await client.poll();
      const ack: { id: string; orderId: string; eventType: string }[] = [];
      let failed: string | null = null;
      for (const ev of events) {
        const type = String(ev.eventType ?? ev.status ?? '').toUpperCase();
        const eventId = ev.id ?? ev._id ?? ev.eventId;
        const key = eventId ?? `${ev.orderId}:${type}`;
        const seen = await this.db().selectFrom('queroEvents').select('eventKey').where('integrationId', '=', i.id).where('eventKey', '=', key).executeTakeFirst();
        if (!seen) {
          try {
            await this.handleEvent(i, client, ev, type);
            await this.db()
              .insertInto('queroEvents')
              .values({ integrationId: i.id, eventKey: key, queroOrderId: ev.orderId, eventType: type, payload: JSON.stringify(ev) })
              .onConflict((oc) => oc.doNothing())
              .execute();
          } catch (e) {
            // não confirma: a Quero manda de novo na próxima consulta
            failed = `Pedido ${ev.orderCode ?? ev.orderId}: ${errText(e)}`;
            this.logger.warn(`[${i.storeId}] ${failed}`);
            continue;
          }
        }
        ack.push({ id: eventId ?? ev.orderId, orderId: ev.orderId, eventType: type });
      }
      if (ack.length) await client.acknowledge(ack);
      await this.checkOpen(i, client);
      await this.db()
        .updateTable('queroIntegrations')
        .set(failed ? { lastPollAt: now, lastError: failed, lastErrorAt: now } : { lastPollAt: now, lastOkAt: now, lastError: null })
        .where('id', '=', i.id)
        .execute();
    } catch (e) {
      await this.db().updateTable('queroIntegrations').set({ lastPollAt: now, lastError: errText(e), lastErrorAt: now }).where('id', '=', i.id).execute();
    }
  }

  private async handleEvent(i: Integration, client: QueroClient, ev: QueroEvent, type: string) {
    const link = await this.db().selectFrom('queroOrders').select(['orderId']).where('integrationId', '=', i.id).where('queroOrderId', '=', ev.orderId).executeTakeFirst();
    if (type === 'CANCELLED') {
      if (link) await this.cancelFromQuero(i, link.orderId);
      return;
    }
    // pedido que ainda não temos (novo, ou já aceito no painel da Quero): traz
    if (!link && ['CREATED', 'CONFIRMED', 'PLACED'].includes(type)) {
      const order = await client.getOrder(ev.orderId);
      const id = await this.importOrder(i, order);
      // já andou no painel da Quero antes de chegar aqui
      await this.followQuero(i.tenantId, id, order.lastEvent ?? type);
      return;
    }
    // a loja mexeu no painel da Quero (ou é o eco do que nós mandamos, que não muda nada)
    if (link) await this.followQuero(i.tenantId, link.orderId, type);
  }

  /**
   * Leva o pedido daqui até a etapa em que ele está na Quero, sem mandar o aviso de volta. Só anda para a frente.
   * Concluído lá, mas a receber aqui: para em Entrega, e a loja conclui depois de conferir o pagamento.
   */
  private async followQuero(tenantId: string, orderId: string, event: string | undefined) {
    const step = QUERO_STEP[String(event ?? '').toUpperCase()];
    if (step === -1) return this.cancelFromQuero({ tenantId }, orderId);
    if (!step) return;
    await this.database.withTenant({ tenantId }, async (trx) => {
      await sql`SELECT set_config('app.quero_sync', 'off', true)`.execute(trx);
      const o = await trx.selectFrom('orders').select(['status', 'isPaid', 'preparingAt', 'dispatchedAt']).where('id', '=', orderId).forUpdate().executeTakeFirst();
      if (!o || o.status === 'cancelled') return;
      const known = await trx.selectFrom('queroOrders').select(['confirmedAt', 'dispatchedAt', 'completedAt']).where('orderId', '=', orderId).executeTakeFirst();
      // etapa que já sabíamos (ou eco do nosso aviso): se a loja voltou o pedido aqui, ele fica onde ela deixou
      const news = !(step >= 3 ? known?.completedAt : step >= 2 ? known?.dispatchedAt : known?.confirmedAt);
      const to = step >= 3 && o.isPaid ? 'completed' : step >= 2 ? 'dispatch' : 'preparing';
      const now = new Date();
      if (news && STEP[o.status] < STEP[to]) {
        await trx
          .updateTable('orders')
          .set({ status: to, ...(o.preparingAt ? {} : { preparingAt: now }), ...(STEP[to] >= 2 && !o.dispatchedAt ? { dispatchedAt: now } : {}) })
          .where('id', '=', orderId)
          .execute();
        await syncDeliveryOnStatus(trx, orderId, o.status, to);
      }
      await trx
        .updateTable('queroOrders')
        .set({
          confirmedAt: sql`coalesce(confirmed_at, now())`,
          ...(step >= 2 ? { dispatchedAt: sql`coalesce(dispatched_at, now())` } : {}),
          ...(step >= 3 ? { completedAt: sql`coalesce(completed_at, now())` } : {}),
          // a Quero já está na mesma etapa ou adiante: não há o que avisar
          ...(STEP[o.status] <= step ? { syncPending: false, syncAttempts: 0, nextSyncAt: null, lastError: null } : {}),
        })
        .where('orderId', '=', orderId)
        .execute();
    });
  }

  /** Pedidos em aberto aqui: confere de tempos em tempos se já andaram na Quero (evento perdido ou antigo). */
  private async checkOpen(i: Integration, client: QueroClient) {
    const open = await this.database.withTenant({ tenantId: i.tenantId }, (trx) =>
      trx
        .selectFrom('orders as o')
        .innerJoin('queroOrders as q', 'q.orderId', 'o.id')
        .select(['o.id', 'q.queroOrderId'])
        .where('q.integrationId', '=', i.id)
        .where('q.completedAt', 'is', null)
        .where('o.status', 'in', ['placed', 'preparing', 'dispatch'])
        .where('o.placedAt', '>', new Date(Date.now() - 3 * 24 * 3600_000))
        .orderBy('o.placedAt', 'desc')
        .limit(50)
        .execute(),
    );
    const now = Date.now();
    for (const [id, at] of this.checked) if (now - at > 2 * CHECK_MS) this.checked.delete(id);
    for (const o of open.filter((x) => now - (this.checked.get(x.id) ?? 0) >= CHECK_MS).slice(0, CHECK_LIMIT)) {
      this.checked.set(o.id, now);
      try {
        await this.followQuero(i.tenantId, o.id, (await client.getOrder(o.queroOrderId)).lastEvent);
      } catch (e) {
        this.logger.warn(`[${i.storeId}] Conferência do pedido ${o.queroOrderId}: ${errText(e)}`);
      }
    }
  }

  /** Cria o pedido daqui a partir do pedido da Quero. */
  async importOrder(i: Integration, q: QueroOrder) {
    return this.database.withTenant({ tenantId: i.tenantId }, async (trx) => {
      const store = await trx
        .selectFrom('stores')
        .select(['id', 'city', 'state', 'deliveryTimeMin', 'deliveryTimeMax', 'pickupTimeMin', 'pickupTimeMax'])
        .where('id', '=', i.storeId)
        .executeTakeFirstOrThrow();
      const type = String(q.type ?? 'DELIVERY').toUpperCase() === 'TAKEOUT' ? 'pickup' : 'delivery';

      // itens: total da Quero; preço unitário já com os adicionais
      const items = (q.items ?? []).map((it) => {
        const quantity = Math.max(1, Math.round(Number(it.quantity) || 1));
        const options = (it.options ?? []).map((o) => {
          const qty = Math.max(1, Math.round(Number(o.quantity) || 1));
          const unit = o.unitPrice !== undefined ? cents(o.unitPrice) : Math.round(cents(o.totalPrice) / qty);
          return { groupName: clip(o.groupName ?? o.group?.name, 80) ?? 'Adicionais', name: clip(o.name, 120) ?? 'Opção', unitPriceCents: unit, quantity: qty };
        });
        const total = it.totalPrice ? cents(it.totalPrice) : (cents(it.unitPrice) + cents(it.optionsPrice)) * quantity;
        return {
          name: clip(it.name, 200) ?? 'Item',
          externalCode: clip(it.externalCode, 80),
          quantity,
          unitPriceCents: Math.round(total / quantity),
          totalCents: total,
          notes: clip(it.specialInstructions, 500),
          options,
        };
      });
      const subtotalCents = items.reduce((n, it) => n + it.totalCents, 0);

      // taxas que ficam com a loja; as da Quero não entram no caixa daqui
      const fees = q.otherFees ?? [];
      const mine = (f: (typeof fees)[number]) => !f.receivedBy || String(f.receivedBy).toUpperCase() === 'MERCHANT';
      const deliveryFeeCents = fees.filter((f) => f.type === 'DELIVERY_FEE' && mine(f)).reduce((n, f) => n + cents(f.price), 0);
      const extraFeeCents = fees.filter((f) => f.type !== 'DELIVERY_FEE' && mine(f)).reduce((n, f) => n + cents(f.price), 0);
      const discountCents = q.total?.discount ? cents(q.total.discount) : (q.discounts ?? []).reduce((n, d) => n + cents(d.amount), 0);
      const totalCents = Math.max(0, subtotalCents + deliveryFeeCents + extraFeeCents - discountCents);

      // pagamento: pago no app ou a cobrar na entrega
      const pay = q.payments ?? {};
      const method = pay.methods?.[0];
      const prepaid = (Number(pay.pending ?? 0) <= 0 && Number(pay.prepaid ?? 0) > 0) || String(method?.type ?? '').toUpperCase() === 'PREPAID';
      let paymentMethod: PaymentMethod | null = null;
      let changeForCents: number | null = null;
      if (prepaid) paymentMethod = 'marketplace';
      else {
        const m = String(method?.method ?? '').toUpperCase();
        const info = String(method?.methodInfo ?? '').toLowerCase();
        if (info.includes('pix')) paymentMethod = 'pix';
        else if (isVoucher(m, info, method?.brand)) paymentMethod = 'voucher';
        else if (m === 'CASH') {
          paymentMethod = 'cash';
          const change = cents(method?.changeFor);
          changeForCents = change > totalCents ? change : null;
        } else if (m === 'CREDIT') paymentMethod = 'credit_card';
        else if (m === 'DEBIT') paymentMethod = 'debit_card';
      }

      // cliente
      const phone = (q.customer?.phone?.number ?? '').replace(/\D/g, '') || null;
      const name = clip(q.customer?.name, 120) ?? 'Cliente Quero';
      let customerId: string | null = null;
      if (phone) {
        customerId = await saveCustomer(trx, i.tenantId, name, phone);
      }

      const a = q.delivery?.deliveryAddress;
      const deliveredBy = String(q.delivery?.deliveredBy ?? '').toUpperCase() || null;
      const deliveryAddress =
        type === 'delivery'
          ? {
              zipCode: clip(a?.postalCode, 12),
              street: clip(a?.street, 200) ?? clip(a?.formattedAddress, 200) ?? '',
              number: clip(a?.number, 20) ?? 's/n',
              complement: clip(a?.complement, 200),
              reference: clip(a?.reference, 200),
              neighborhood: clip(a?.district, 120) ?? '',
              city: clip(a?.city, 120) ?? store.city,
              state: clip(a?.state, 2) ?? store.state,
            }
          : null;

      const reported = q.total?.orderAmount ? cents(q.total.orderAmount) : null;
      const notes = [
        clip(q.extraInfo, 500),
        deliveredBy === 'MARKETPLACE' ? 'Entrega feita pela Quero.' : null,
        reported !== null && reported !== totalCents ? `Total na Quero: R$ ${(reported / 100).toFixed(2).replace('.', ',')} (inclui taxas da plataforma).` : null,
      ]
        .filter(Boolean)
        .join(' ');

      const { n: number } = await sql<{ n: number }>`SELECT next_order_number(${i.storeId}) AS n`.execute(trx).then((r) => r.rows[0]);
      const now = Date.now();
      const minutes = (m: number) => new Date(now + m * 60_000);
      const accept = i.autoAccept;
      const coords = a?.coordinates;
      const hasPoint = type === 'delivery' && Number.isFinite(coords?.latitude) && Number.isFinite(coords?.longitude) && (coords!.latitude !== 0 || coords!.longitude !== 0);

      const order = await trx
        .insertInto('orders')
        .values({
          tenantId: i.tenantId,
          storeId: i.storeId,
          number,
          channel: 'quero',
          type,
          externalId: q.id,
          externalDisplayId: clip(q.displayId, 40),
          customerId,
          customerName: name,
          customerPhone: phone,
          deliveryAddress: deliveryAddress ? JSON.stringify(deliveryAddress) : null,
          ...(hasPoint
            ? { deliveryLocation: sql<string>`ST_SetSRID(ST_MakePoint(${coords!.longitude}, ${coords!.latitude}), 4326)::geography`, deliveryLocationSource: 'geocoded' }
            : {}),
          subtotalCents,
          deliveryFeeCents,
          extraFeeCents,
          discountCents,
          totalCents,
          paymentMethod,
          changeForCents,
          isPaid: paymentMethod === 'marketplace',
          notes: notes || null,
          status: accept ? 'preparing' : 'placed',
          preparingAt: accept ? new Date(now) : null,
          estimatedReadyAt: minutes(type === 'delivery' ? store.deliveryTimeMin : store.pickupTimeMin),
          estimatedDeliveryAt: q.delivery?.estimatedDeliveryDateTime
            ? new Date(q.delivery.estimatedDeliveryDateTime)
            : minutes(type === 'delivery' ? store.deliveryTimeMax : store.pickupTimeMax),
        })
        .returning('id')
        .executeTakeFirstOrThrow();

      for (const it of items) {
        const row = await trx
          .insertInto('orderItems')
          .values({
            tenantId: i.tenantId,
            orderId: order.id,
            productId: null,
            name: it.name,
            externalCode: it.externalCode,
            unitPriceCents: it.unitPriceCents,
            quantity: it.quantity,
            totalCents: it.totalCents,
            notes: it.notes,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        if (it.options.length) {
          await trx
            .insertInto('orderItemOptions')
            .values(it.options.map((o) => ({ tenantId: i.tenantId, orderItemId: row.id, optionId: null, ...o })))
            .execute();
        }
      }

      await trx
        .insertInto('queroOrders')
        .values({
          orderId: order.id,
          tenantId: i.tenantId,
          integrationId: i.id,
          queroOrderId: q.id,
          deliveredBy,
          raw: JSON.stringify(q),
          // aceito automaticamente: avisa a Quero na próxima rodada
          ...(accept ? { syncPending: true, nextSyncAt: new Date() } : {}),
        })
        .execute();
      return order.id;
    });
  }

  /** A Quero (ou o cliente) cancelou: cancela aqui sem mandar o cancelamento de volta. */
  private async cancelFromQuero(i: Pick<Integration, 'tenantId'>, orderId: string) {
    await this.database.withTenant({ tenantId: i.tenantId }, async (trx) => {
      await sql`SELECT set_config('app.quero_sync', 'off', true)`.execute(trx);
      const o = await trx.selectFrom('orders').select(['status']).where('id', '=', orderId).forUpdate().executeTakeFirst();
      if (o && o.status !== 'cancelled' && o.status !== 'completed') {
        await trx.updateTable('orders').set({ status: 'cancelled', cancelReason: 'Cancelado pela Quero' }).where('id', '=', orderId).execute();
        await syncDeliveryOnStatus(trx, orderId, o.status, 'cancelled');
      }
      await trx.updateTable('queroOrders').set({ cancelledAt: new Date(), syncPending: false }).where('orderId', '=', orderId).execute();
    });
  }

  // ------------------------------------------------------------------ status indo para a Quero

  async syncDue() {
    const due = await this.db()
      .selectFrom('queroOrders as qo')
      .innerJoin('queroIntegrations as i', 'i.id', 'qo.integrationId')
      .select([
        'qo.orderId',
        'qo.tenantId',
        'qo.queroOrderId',
        'qo.confirmedAt',
        'qo.dispatchedAt',
        'qo.completedAt',
        'qo.cancelledAt',
        'qo.syncAttempts',
        'i.environment',
        'i.placeId',
        'i.token',
        'i.isActive',
      ])
      .where('qo.syncPending', '=', true)
      .where('qo.nextSyncAt', '<=', new Date())
      .orderBy('qo.nextSyncAt')
      .limit(30)
      .execute();
    for (const row of due) {
      if (!row.isActive) continue;
      await this.syncOne(row);
    }
  }

  /** Manda para a Quero as etapas que faltam (aceito → enviado/pronto → concluído), ou o cancelamento. */
  private async syncOne(row: {
    orderId: string;
    tenantId: string;
    queroOrderId: string;
    confirmedAt: Date | null;
    dispatchedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    syncAttempts: number;
    environment: string;
    placeId: string;
    token: string;
  }) {
    const order = await this.database.withTenant({ tenantId: row.tenantId }, (trx) =>
      trx.selectFrom('orders').select(['status', 'type', 'cancelReason']).where('id', '=', row.orderId).executeTakeFirst(),
    );
    if (!order) return;
    const client = this.client(row);
    const done = (col: 'confirmedAt' | 'dispatchedAt' | 'completedAt' | 'cancelledAt') =>
      this.db().updateTable('queroOrders').set({ [col]: new Date() }).where('orderId', '=', row.orderId).execute();
    /**
     * Avisa uma etapa. Recusada com 422 = o pedido já não está na etapa anterior lá (a loja mexeu no painel da
     * Quero, ou a resposta do primeiro aviso se perdeu): confere onde ele está e, se já passou, segue adiante.
     */
    let remote = '';
    const advance = async (step: number, col: 'confirmedAt' | 'dispatchedAt' | 'completedAt', send: () => Promise<unknown>) => {
      try {
        await send();
      } catch (e) {
        if (!(e instanceof QueroError) || e.status !== 422) throw e;
        const last = String((await client.getOrder(row.queroOrderId).catch(() => null))?.lastEvent ?? '').toUpperCase();
        const there = QUERO_STEP[last];
        if (there === -1) throw new QueroCancelled();
        remote = last;
        // aceitar só é recusado assim quando o pedido já saiu da espera, mesmo que a etapa não venha na consulta
        const past = (there ?? 0) >= step || (step === 1 && /status/i.test(e.message));
        if (!past) throw e;
        this.logger.log(`Pedido ${row.queroOrderId}: a Quero já tinha passado da etapa ${step} (${last || 'sem etapa na consulta'})`);
      }
      await done(col);
    };
    try {
      if (order.status === 'cancelled') {
        if (!row.cancelledAt) {
          await client.requestCancellation(row.queroOrderId, cancelCodeFor(order.cancelReason), order.cancelReason ?? 'Cancelado pela loja');
          await done('cancelledAt');
        }
      } else {
        const step = STEP[order.status];
        if (step >= 1 && !row.confirmedAt) await advance(1, 'confirmedAt', () => client.confirm(row.queroOrderId));
        if (step >= 2 && !row.dispatchedAt) await advance(2, 'dispatchedAt', () => (order.type === 'pickup' ? client.readyForPickup(row.queroOrderId) : client.dispatch(row.queroOrderId)));
        if (step >= 3 && !row.completedAt) await advance(3, 'completedAt', () => client.deliveryCompleted(row.queroOrderId));
      }
      await this.db().updateTable('queroOrders').set({ syncPending: false, syncAttempts: 0, lastError: null, nextSyncAt: null }).where('orderId', '=', row.orderId).execute();
      // na Quero o pedido está mais adiantado do que aqui
      if (remote && order.status !== 'cancelled') await this.followQuero(row.tenantId, row.orderId, remote);
    } catch (e) {
      if (e instanceof QueroCancelled) return this.cancelFromQuero(row, row.orderId);
      const attempts = row.syncAttempts + 1;
      // erro de quem chamou (4xx, menos limite de uso) não melhora tentando de novo muitas vezes
      const giveUp = attempts >= MAX_ATTEMPTS || (e instanceof QueroError && e.status >= 400 && e.status < 500 && e.status !== 429 && attempts >= 3);
      const waitMs = Math.min(15_000 * 2 ** (attempts - 1), 10 * 60_000);
      await this.db()
        .updateTable('queroOrders')
        .set({ syncAttempts: attempts, lastError: errText(e), syncPending: !giveUp, nextSyncAt: giveUp ? null : new Date(Date.now() + waitMs) })
        .where('orderId', '=', row.orderId)
        .execute();
    }
  }

  // ------------------------------------------------------------------ painel

  private async assertStore(user: AuthUser, storeId: string) {
    const s = await this.database.withTenant(user, (trx) => trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst());
    if (!s) throw new NotFoundException('Loja não encontrada');
  }

  /** Configuração da loja (o token nunca volta). */
  async getConfig(user: AuthUser, storeId: string) {
    await this.assertStore(user, storeId);
    const enabled = await integrationEnabled(this.db(), storeId, 'quero');
    const i = await this.db()
      .selectFrom('queroIntegrations')
      .select(['environment', 'placeId', 'isActive', 'autoAccept', 'lastPollAt', 'lastOkAt', 'lastError', 'lastErrorAt', 'updatedAt'])
      .where('storeId', '=', storeId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    if (!i) return { enabled, configured: false as const };
    const pending = await this.db()
      .selectFrom('queroOrders as qo')
      .innerJoin('queroIntegrations as i', 'i.id', 'qo.integrationId')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('i.storeId', '=', storeId)
      .where('qo.lastError', 'is not', null)
      .executeTakeFirstOrThrow();
    return { enabled, configured: true as const, ...i, ordersWithError: pending.n };
  }

  /** Salva (e testa na Quero antes de salvar). Token vazio = mantém o atual. */
  async saveConfig(user: AuthUser, storeId: string, dto: { environment: QueroEnvironment; placeId: string; token?: string; isActive: boolean; autoAccept: boolean }) {
    await this.assertStore(user, storeId);
    await assertIntegrationEnabled(this.db(), storeId, 'quero');
    const placeId = dto.placeId.trim().toLowerCase();
    const cur = await this.db().selectFrom('queroIntegrations').select(['id', 'token']).where('storeId', '=', storeId).where('tenantId', '=', user.tenantId).executeTakeFirst();
    const token = dto.token?.trim() || cur?.token;
    if (!token) throw new BadRequestException('Informe o token da Quero');
    if (dto.isActive) {
      try {
        await new QueroClient(dto.environment, placeId, token).ping();
      } catch (e) {
        throw new BadRequestException(`A Quero não aceitou o placeId e o token (${errText(e)}). Confira os dados e o ambiente.`);
      }
    }
    const taken = await this.db()
      .selectFrom('queroIntegrations')
      .select('id')
      .where('environment', '=', dto.environment)
      .where('placeId', '=', placeId)
      .where('storeId', '!=', storeId)
      .executeTakeFirst();
    if (taken) throw new BadRequestException('Este placeId já está ligado a outra loja');
    const values = { environment: dto.environment, placeId, token, isActive: dto.isActive, autoAccept: dto.autoAccept, updatedAt: new Date(), lastError: null };
    if (cur) await this.db().updateTable('queroIntegrations').set(values).where('id', '=', cur.id).execute();
    else await this.db().insertInto('queroIntegrations').values({ ...values, tenantId: user.tenantId, storeId }).execute();
    return this.getConfig(user, storeId);
  }

  /** Cardápio da loja na Quero, como vem de lá (a tela converte e confere antes de gravar). */
  async getMenu(user: AuthUser, storeId: string) {
    await this.assertStore(user, storeId);
    await assertIntegrationEnabled(this.db(), storeId, 'quero');
    const i = await this.db()
      .selectFrom('queroIntegrations')
      .select(['environment', 'placeId', 'token'])
      .where('storeId', '=', storeId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    if (!i) throw new BadRequestException('Ligue a integração com a Quero desta loja em Lojas > Integrações.');
    try {
      return await this.client(i).menu();
    } catch (e) {
      throw new BadRequestException(`Não foi possível ler o cardápio na Quero (${errText(e)}).`);
    }
  }

  /** Situação da sincronização de um pedido (aparece no detalhe). */
  async orderSync(tenantId: string, orderId: string) {
    return this.db()
      .selectFrom('queroOrders')
      .select(['queroOrderId', 'deliveredBy', 'confirmedAt', 'dispatchedAt', 'completedAt', 'cancelledAt', 'syncPending', 'syncAttempts', 'lastError'])
      .where('orderId', '=', orderId)
      .where('tenantId', '=', tenantId)
      .executeTakeFirst();
  }

  /** "Tentar de novo" no detalhe do pedido. */
  async retryOrder(user: AuthUser, orderId: string) {
    const visible = await this.database.withTenant(user, (trx: Trx) => trx.selectFrom('orders').select('id').where('id', '=', orderId).executeTakeFirst());
    if (!visible) throw new NotFoundException('Pedido não encontrado');
    await this.db()
      .updateTable('queroOrders')
      .set({ syncPending: true, syncAttempts: 0, nextSyncAt: new Date(), lastError: null })
      .where('orderId', '=', orderId)
      .where('tenantId', '=', user.tenantId)
      .execute();
    return { ok: true };
  }
}
