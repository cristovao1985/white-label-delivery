import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import type { PaymentMethod } from '../db/types';
import { isVoucher } from '../common/voucher';
import { assertIntegrationEnabled, integrationEnabled } from '../common/integration-access';
import { syncDeliveryOnStatus } from '../deliveries/delivery-sync';
import { IfoodClient, IfoodError, ifoodConfigured, pickCancelCode, type IfoodEvent, type IfoodOption, type IfoodOrder } from './ifood.client';

const POLL_MS = 30_000; // o iFood pede consulta a cada 30 s (é o que mantém a loja "online")
const SYNC_MS = 10_000;
const MAX_ATTEMPTS = 10;
const LOCK_POLL = 74_032_001;
const LOCK_SYNC = 74_032_002;

type Integration = { id: string; tenantId: string; storeId: string; merchantId: string; autoAccept: boolean };

const STEP = { placed: 0, preparing: 1, dispatch: 2, completed: 3, cancelled: -1 } as const;

const cents = (v: number | null | undefined) => Math.round(Number(v ?? 0) * 100) || 0;
const clip = (s: string | null | undefined, n: number) => (s ?? '').trim().slice(0, n) || null;
const money = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const date = (s: string | null | undefined) => {
  const d = s ? new Date(s) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

const METHOD_LABEL: Record<string, string> = {
  CASH: 'Dinheiro',
  CREDIT: 'Crédito',
  DEBIT: 'Débito',
  PIX: 'Pix',
  MEAL_VOUCHER: 'Vale-refeição',
  FOOD_VOUCHER: 'Vale-alimentação',
  DIGITAL_WALLET: 'Carteira digital',
  GIFT_CARD: 'Vale-presente',
};

@Injectable()
export class IfoodService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('iFood');
  private timers: NodeJS.Timeout[] = [];
  private busy = { poll: false, sync: false };

  constructor(private readonly database: DatabaseService) {}

  private db() {
    return this.database.db;
  }

  onModuleInit() {
    if (process.env.IFOOD_WORKER === 'off' || !ifoodConfigured()) return;
    this.timers.push(setInterval(() => void this.tick('poll'), POLL_MS));
    this.timers.push(setInterval(() => void this.tick('sync'), SYNC_MS));
  }

  onModuleDestroy() {
    this.timers.forEach(clearInterval);
  }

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

  /** Uma consulta para todas as lojas ligadas; cada evento vai para a loja dele. */
  async pollAll() {
    const list: Integration[] = await this.db()
      .selectFrom('ifoodIntegrations as i')
      // só lojas com o iFood liberado pela plataforma
      .innerJoin('storeIntegrationAccess as a', (j) => j.onRef('a.storeId', '=', 'i.storeId').on('a.ifood', '=', true))
      .select(['i.id', 'i.tenantId', 'i.storeId', 'i.merchantId', 'i.autoAccept'])
      .where('i.isActive', '=', true)
      .execute();
    if (!list.length) return;
    const byMerchant = new Map(list.map((i) => [i.merchantId, i]));
    const now = new Date();
    const ids = list.map((i) => i.id);
    let events: IfoodEvent[];
    try {
      events = await IfoodClient.poll([...byMerchant.keys()]);
    } catch (e) {
      await this.db().updateTable('ifoodIntegrations').set({ lastPollAt: now, lastError: errText(e), lastErrorAt: now }).where('id', 'in', ids).execute();
      return;
    }
    // eventos em ordem: pedido novo antes do cancelamento dele
    events.sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')));
    const ack: string[] = [];
    const failed = new Map<string, string>();
    for (const ev of events) {
      const i = byMerchant.get(ev.merchantId);
      if (!i) {
        ack.push(ev.id);
        continue;
      }
      const seen = await this.db().selectFrom('ifoodEvents').select('eventId').where('eventId', '=', ev.id).executeTakeFirst();
      if (!seen) {
        try {
          await this.handleEvent(i, ev);
          await this.db()
            .insertInto('ifoodEvents')
            .values({ eventId: ev.id, merchantId: ev.merchantId, ifoodOrderId: ev.orderId ?? null, code: ev.code, payload: JSON.stringify(ev) })
            .onConflict((oc) => oc.doNothing())
            .execute();
        } catch (e) {
          // sem confirmação: o iFood manda de novo na próxima consulta
          const msg = `Pedido ${ev.orderId}: ${errText(e)}`;
          failed.set(i.id, msg);
          this.logger.warn(`[${i.storeId}] ${msg}`);
          continue;
        }
      }
      ack.push(ev.id);
    }
    try {
      if (ack.length) await IfoodClient.acknowledge(ack);
    } catch (e) {
      this.logger.warn(`Confirmação de eventos falhou: ${errText(e)}`);
    }
    const ok = ids.filter((id) => !failed.has(id));
    if (ok.length) await this.db().updateTable('ifoodIntegrations').set({ lastPollAt: now, lastOkAt: now, lastError: null }).where('id', 'in', ok).execute();
    for (const [id, msg] of failed) await this.db().updateTable('ifoodIntegrations').set({ lastPollAt: now, lastError: msg, lastErrorAt: now }).where('id', '=', id).execute();
  }

  private async handleEvent(i: Integration, ev: IfoodEvent) {
    if (!ev.orderId) return;
    const code = String(ev.code ?? '').toUpperCase();
    const link = await this.db().selectFrom('ifoodOrders').select(['orderId']).where('ifoodOrderId', '=', ev.orderId).executeTakeFirst();
    const meta = (ev.metadata ?? {}) as Record<string, unknown>;

    if (code === 'CAN') {
      if (link) await this.cancelFromIfood(i, link.orderId, String(meta.CANCEL_REASON ?? meta.reason ?? meta.description ?? '') || null);
      return;
    }
    if (!link) {
      // pedido que ainda não temos: traz (novo ou já aceito em outro lugar)
      if (['PLC', 'CFM'].includes(code)) await this.importOrder(i, await IfoodClient.getOrder(ev.orderId));
      return;
    }
    if (code === 'CARF') {
      await this.db()
        .updateTable('ifoodOrders')
        .set({ lastError: `O iFood não aceitou o cancelamento${meta.description ? `: ${String(meta.description)}` : ''}. Cancele pelo Portal do Parceiro.`, cancelledAt: null })
        .where('orderId', '=', link.orderId)
        .execute();
      return;
    }
    if (code === 'HSD') {
      // cliente pediu para cancelar (ou outra negociação): a loja decide no detalhe do pedido
      const disputeId = String(meta.disputeId ?? meta.id ?? '');
      if (!disputeId) return;
      await this.db()
        .updateTable('ifoodOrders')
        .set({
          disputeId,
          disputeMessage: clip(String(meta.message ?? meta.description ?? meta.reason ?? 'O cliente pediu para cancelar o pedido.'), 500),
          disputeExpiresAt: date(String(meta.expiresAt ?? '')),
          disputeAnswered: null,
        })
        .where('orderId', '=', link.orderId)
        .execute();
      return;
    }
    if (code === 'HSS') {
      await this.db().updateTable('ifoodOrders').set({ disputeAnswered: sql`coalesce(dispute_answered, 'expired')` }).where('orderId', '=', link.orderId).execute();
    }
    // os demais (avisos do que nós mesmos mandamos, código de entrega...) só são confirmados
  }

  /** Itens do iFood: complementos (2º nível) e customizações (3º nível) viram adicionais. */
  private optionsOf(options: IfoodOption[] | undefined) {
    const out: { groupName: string; name: string; unitPriceCents: number; quantity: number }[] = [];
    for (const o of options ?? []) {
      const qty = Math.max(1, Math.round(Number(o.quantity) || 1));
      out.push({ groupName: clip(o.groupName, 80) ?? 'Complementos', name: clip(o.name, 120) ?? 'Opção', unitPriceCents: cents(o.unitPrice ?? (o.price ?? 0) / qty), quantity: qty });
      for (const c of o.customizations ?? []) {
        const cq = Math.max(1, Math.round(Number(c.quantity) || 1));
        out.push({
          groupName: clip(`${o.name ?? ''} › ${c.groupName ?? ''}`, 80) ?? 'Complementos',
          name: clip(c.name, 120) ?? 'Opção',
          unitPriceCents: cents(c.unitPrice ?? (c.price ?? 0) / cq),
          quantity: cq,
        });
      }
    }
    return out;
  }

  /** Cria o pedido daqui a partir do pedido do iFood. */
  async importOrder(i: Integration, q: IfoodOrder) {
    return this.database.withTenant({ tenantId: i.tenantId }, async (trx) => {
      const store = await trx
        .selectFrom('stores')
        .select(['id', 'city', 'state', 'deliveryTimeMin', 'deliveryTimeMax', 'pickupTimeMin', 'pickupTimeMax'])
        .where('id', '=', i.storeId)
        .executeTakeFirstOrThrow();
      const type = String(q.orderType ?? 'DELIVERY').toUpperCase() === 'DELIVERY' ? 'delivery' : 'pickup';
      const deliveredBy = String(q.delivery?.deliveredBy ?? '').toUpperCase() || null;

      const items = (q.items ?? []).map((it) => {
        const quantity = Math.max(1, Math.round(Number(it.quantity) || 1));
        const total = it.totalPrice !== undefined ? cents(it.totalPrice) : (cents(it.unitPrice) + cents(it.optionsPrice)) * quantity;
        return {
          name: clip(it.name, 200) ?? 'Item',
          externalCode: clip(it.externalCode, 80),
          quantity,
          unitPriceCents: Math.round(total / quantity),
          totalCents: total,
          notes: clip(it.observations, 500),
          options: this.optionsOf(it.options),
        };
      });
      const subtotalCents = items.reduce((n, it) => n + it.totalCents, 0);

      // taxa de entrega só é da loja quando a loja entrega; taxas do iFood (serviço etc.) ficam fora
      const deliveryFeeCents = type === 'delivery' && deliveredBy !== 'IFOOD' ? cents(q.total?.deliveryFee) : 0;
      const extraFeeCents = (q.additionalFees ?? [])
        .filter((f) => (f.liabilities ?? []).some((l) => String(l.name).toUpperCase() === 'MERCHANT'))
        .reduce((n, f) => n + cents(f.value), 0);
      const discountCents = cents(q.total?.benefits);
      const ifoodPaysCents = (q.benefits ?? [])
        .flatMap((b) => b.sponsorshipValues ?? [])
        .filter((s) => String(s.name).toUpperCase() === 'IFOOD')
        .reduce((n, s) => n + cents(s.value), 0);
      const totalCents = Math.max(0, subtotalCents + deliveryFeeCents + extraFeeCents - discountCents);

      // pagamento: tudo pago no app, ou a forma que falta cobrar
      const methods = q.payments?.methods ?? [];
      const pendingCents = cents(q.payments?.pending);
      let paymentMethod: PaymentMethod | null = null;
      let changeForCents: number | null = null;
      if (pendingCents <= 0) paymentMethod = 'marketplace';
      else {
        const m = methods.find((x) => !x.prepaid) ?? methods[0];
        const kind = String(m?.method ?? '').toUpperCase();
        // vale primeiro: maquininha de vale pode vir como cartão com a bandeira do vale (Sodexo, Alelo...)
        if (isVoucher(kind, m?.card?.brand)) paymentMethod = 'voucher';
        else if (kind === 'CASH') {
          paymentMethod = 'cash';
          const change = cents(m?.cash?.changeFor);
          changeForCents = change > pendingCents ? change : null;
        } else if (kind === 'CREDIT') paymentMethod = 'credit_card';
        else if (kind === 'DEBIT') paymentMethod = 'debit_card';
        else if (kind === 'PIX') paymentMethod = 'pix';
      }
      const payText = methods
        .map((m) => `${METHOD_LABEL[String(m.method).toUpperCase()] ?? m.method}${m.card?.brand ? ` ${m.card.brand}` : ''} ${money(cents(m.value))}${m.prepaid ? ' (pago no iFood)' : ''}`)
        .join(' + ');

      const name = clip(q.customer?.name, 120) ?? 'Cliente iFood';
      const a = q.delivery?.deliveryAddress;
      const deliveryAddress =
        type === 'delivery'
          ? {
              zipCode: clip(a?.postalCode, 12),
              street: clip(a?.streetName, 200) ?? clip(a?.formattedAddress, 200) ?? '',
              number: clip(a?.streetNumber, 20) ?? 's/n',
              complement: clip(a?.complement, 200),
              reference: clip(a?.reference, 200),
              neighborhood: clip(a?.neighborhood, 120) ?? '',
              city: clip(a?.city, 120) ?? store.city,
              state: clip(a?.state, 2) ?? store.state,
            }
          : null;

      const phone = q.customer?.phone;
      const reported = q.total?.orderAmount !== undefined ? cents(q.total.orderAmount) : null;
      const notes = [
        q.isTest ? 'PEDIDO DE TESTE do iFood.' : null,
        clip(q.extraInfo, 500),
        type === 'delivery' ? clip(q.delivery?.observations, 300) : null,
        deliveredBy === 'IFOOD' ? 'Entrega feita pelo iFood.' : null,
        phone?.number ? `Telefone pelo iFood: ${phone.number}${phone.localizer ? `, código ${phone.localizer}` : ''}.` : null,
        methods.length > 1 || pendingCents > 0 ? `Pagamento: ${payText}.` : null,
        pendingCents > 0 ? `Cobrar na entrega: ${money(pendingCents)}.` : null,
        ifoodPaysCents > 0 ? `Desconto pago pelo iFood: ${money(ifoodPaysCents)}.` : null,
        reported !== null && reported !== totalCents ? `Total no iFood: ${money(reported)} (inclui taxas do iFood).` : null,
      ]
        .filter(Boolean)
        .join(' ');

      // agendado: entra como novo e espera a hora; o aceite automático só confirma no iFood
      const scheduledFor = q.orderTiming === 'SCHEDULED' ? date(q.schedule?.deliveryDateTimeStart) : null;
      const accept = i.autoAccept && !scheduledFor;
      const { n: number } = await sql<{ n: number }>`SELECT next_order_number(${i.storeId}) AS n`.execute(trx).then((r) => r.rows[0]);
      const now = Date.now();
      const minutes = (m: number) => new Date(now + m * 60_000);
      const coords = a?.coordinates;
      const hasPoint = type === 'delivery' && Number.isFinite(coords?.latitude) && Number.isFinite(coords?.longitude) && (coords!.latitude !== 0 || coords!.longitude !== 0);
      const promised = scheduledFor ?? date(type === 'delivery' ? q.delivery?.deliveryDateTime : q.takeout?.takeoutDateTime);

      const order = await trx
        .insertInto('orders')
        .values({
          tenantId: i.tenantId,
          storeId: i.storeId,
          number,
          channel: 'ifood',
          type,
          externalId: q.id,
          externalDisplayId: clip(q.displayId, 40),
          customerId: null, // o iFood não passa o telefone real: não dá para casar com o cadastro
          customerName: name,
          customerPhone: null,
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
          scheduledFor,
          status: accept ? 'preparing' : 'placed',
          preparingAt: accept ? new Date(now) : null,
          estimatedReadyAt: scheduledFor ?? minutes(type === 'delivery' ? store.deliveryTimeMin : store.pickupTimeMin),
          estimatedDeliveryAt: promised ?? minutes(type === 'delivery' ? store.deliveryTimeMax : store.pickupTimeMax),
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
        .insertInto('ifoodOrders')
        .values({
          orderId: order.id,
          tenantId: i.tenantId,
          integrationId: i.id,
          ifoodOrderId: q.id,
          deliveredBy,
          pickupCode: clip(q.delivery?.pickupCode, 20),
          phoneNumber: clip(phone?.number, 30),
          phoneLocalizer: clip(phone?.localizer, 20),
          phoneLocalizerUntil: date(phone?.localizerExpiration),
          raw: JSON.stringify(q),
          // aceite automático (também do agendado, que só é confirmado): avisa o iFood já
          ...(i.autoAccept ? { syncPending: true, nextSyncAt: new Date() } : {}),
        })
        .execute();
      return order.id;
    });
  }

  /** O iFood (ou o cliente) cancelou: cancela aqui sem mandar o cancelamento de volta. */
  private async cancelFromIfood(i: Integration, orderId: string, reason: string | null) {
    await this.database.withTenant({ tenantId: i.tenantId }, async (trx) => {
      await sql`SELECT set_config('app.ifood_sync', 'off', true)`.execute(trx);
      const o = await trx.selectFrom('orders').select(['status']).where('id', '=', orderId).forUpdate().executeTakeFirst();
      if (o && o.status !== 'cancelled' && o.status !== 'completed') {
        await trx
          .updateTable('orders')
          .set({ status: 'cancelled', cancelReason: clip(reason ? `Cancelado pelo iFood: ${reason}` : 'Cancelado pelo iFood', 300) })
          .where('id', '=', orderId)
          .execute();
        await syncDeliveryOnStatus(trx, orderId, o.status, 'cancelled');
      }
      await trx
        .updateTable('ifoodOrders')
        .set({ cancelledAt: new Date(), syncPending: false, lastError: null, disputeAnswered: sql`CASE WHEN dispute_id IS NOT NULL THEN coalesce(dispute_answered, 'accepted') END` })
        .where('orderId', '=', orderId)
        .execute();
    });
  }

  // ------------------------------------------------------------------ status indo para o iFood

  async syncDue() {
    const due = await this.db()
      .selectFrom('ifoodOrders as fo')
      .innerJoin('ifoodIntegrations as i', 'i.id', 'fo.integrationId')
      .select([
        'fo.orderId',
        'fo.tenantId',
        'fo.ifoodOrderId',
        'fo.deliveredBy',
        'fo.confirmedAt',
        'fo.preparationStartedAt',
        'fo.dispatchedAt',
        'fo.cancelledAt',
        'fo.syncAttempts',
        'i.isActive',
        'i.autoAccept',
      ])
      .where('fo.syncPending', '=', true)
      .where('fo.nextSyncAt', '<=', new Date())
      .orderBy('fo.nextSyncAt')
      .limit(30)
      .execute();
    for (const row of due) {
      if (!row.isActive) continue;
      await this.syncOne(row);
    }
  }

  /** Manda as etapas que faltam: aceito → preparo → saiu/pronto (ou o cancelamento). */
  private async syncOne(row: {
    orderId: string;
    tenantId: string;
    ifoodOrderId: string;
    deliveredBy: string | null;
    confirmedAt: Date | null;
    preparationStartedAt: Date | null;
    dispatchedAt: Date | null;
    cancelledAt: Date | null;
    syncAttempts: number;
    autoAccept: boolean;
  }) {
    const order = await this.database.withTenant({ tenantId: row.tenantId }, (trx) =>
      trx.selectFrom('orders').select(['status', 'type', 'cancelReason']).where('id', '=', row.orderId).executeTakeFirst(),
    );
    if (!order) return;
    const id = row.ifoodOrderId;
    const done = (col: 'confirmedAt' | 'preparationStartedAt' | 'dispatchedAt' | 'cancelledAt') =>
      this.db().updateTable('ifoodOrders').set({ [col]: new Date() }).where('orderId', '=', row.orderId).execute();
    try {
      if (order.status === 'cancelled') {
        if (!row.cancelledAt) {
          const reasons = await IfoodClient.cancellationReasons(id);
          const pick = pickCancelCode(order.cancelReason, reasons);
          if (!pick) throw new IfoodError(422, 'O iFood não oferece motivo de cancelamento para este pedido. Cancele pelo Portal do Parceiro.');
          await IfoodClient.requestCancellation(id, pick.cancelCodeId, clip(order.cancelReason, 250) ?? pick.description);
          await done('cancelledAt');
        }
      } else {
        // aceite automático confirma até o agendado, que ainda está como novo
        const step = order.status === 'placed' && row.autoAccept ? 0.5 : STEP[order.status];
        if (step >= 0.5 && !row.confirmedAt) {
          await IfoodClient.confirm(id);
          await done('confirmedAt');
        }
        if (step >= 1 && !row.preparationStartedAt) {
          await IfoodClient.startPreparation(id);
          await done('preparationStartedAt');
        }
        if (step >= 2 && !row.dispatchedAt) {
          // retirada no balcão ou entregador do iFood: "pronto"; entrega da loja: "saiu"
          if (order.type === 'pickup' || row.deliveredBy === 'IFOOD') await IfoodClient.readyToPickup(id);
          else await IfoodClient.dispatch(id);
          await done('dispatchedAt');
        }
        // concluído: o iFood encerra sozinho depois da entrega
      }
      await this.db().updateTable('ifoodOrders').set({ syncPending: false, syncAttempts: 0, lastError: null, nextSyncAt: null }).where('orderId', '=', row.orderId).execute();
    } catch (e) {
      const attempts = row.syncAttempts + 1;
      const giveUp = attempts >= MAX_ATTEMPTS || (e instanceof IfoodError && e.status >= 400 && e.status < 500 && e.status !== 429 && attempts >= 3);
      const waitMs = Math.min(15_000 * 2 ** (attempts - 1), 10 * 60_000);
      await this.db()
        .updateTable('ifoodOrders')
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

  async getConfig(user: AuthUser, storeId: string) {
    await this.assertStore(user, storeId);
    const available = ifoodConfigured();
    const enabled = await integrationEnabled(this.db(), storeId, 'ifood');
    const i = await this.db()
      .selectFrom('ifoodIntegrations')
      .select(['merchantId', 'merchantName', 'isActive', 'autoAccept', 'lastPollAt', 'lastOkAt', 'lastError', 'lastErrorAt', 'updatedAt'])
      .where('storeId', '=', storeId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    if (!i) return { available, enabled, configured: false as const };
    const pending = await this.db()
      .selectFrom('ifoodOrders as fo')
      .innerJoin('ifoodIntegrations as i', 'i.id', 'fo.integrationId')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('i.storeId', '=', storeId)
      .where('fo.lastError', 'is not', null)
      .executeTakeFirstOrThrow();
    return { available, enabled, configured: true as const, ...i, ordersWithError: pending.n };
  }

  /** Salva (e confere no iFood se a loja autorizou o app da plataforma). */
  async saveConfig(user: AuthUser, storeId: string, dto: { merchantId: string; isActive: boolean; autoAccept: boolean }) {
    await this.assertStore(user, storeId);
    await assertIntegrationEnabled(this.db(), storeId, 'ifood');
    if (!ifoodConfigured()) throw new BadRequestException('A integração com o iFood ainda não está disponível nesta plataforma');
    const merchantId = dto.merchantId.trim().toLowerCase();
    const taken = await this.db().selectFrom('ifoodIntegrations').select('id').where('merchantId', '=', merchantId).where('storeId', '!=', storeId).executeTakeFirst();
    if (taken) throw new BadRequestException('Esta loja do iFood já está ligada a outra loja');
    let merchantName: string | null = null;
    if (dto.isActive) {
      try {
        merchantName = (await IfoodClient.merchant(merchantId)).name ?? null;
      } catch (e) {
        if (e instanceof IfoodError && (e.status === 403 || e.status === 404 || e.status === 400))
          throw new BadRequestException('O iFood não encontrou esta loja para o nosso aplicativo. Confira o ID da loja e se a permissão foi concedida no Portal do Parceiro.');
        throw new BadRequestException(`Não foi possível falar com o iFood agora (${errText(e)}). Tente de novo.`);
      }
    }
    const cur = await this.db().selectFrom('ifoodIntegrations').select(['id', 'merchantName']).where('storeId', '=', storeId).where('tenantId', '=', user.tenantId).executeTakeFirst();
    const values = { merchantId, merchantName: merchantName ?? cur?.merchantName ?? null, isActive: dto.isActive, autoAccept: dto.autoAccept, updatedAt: new Date(), lastError: null };
    if (cur) await this.db().updateTable('ifoodIntegrations').set(values).where('id', '=', cur.id).execute();
    else await this.db().insertInto('ifoodIntegrations').values({ ...values, tenantId: user.tenantId, storeId }).execute();
    return this.getConfig(user, storeId);
  }

  /** Cardápio da loja no iFood, como vem de lá (a tela converte e confere antes de gravar). */
  async getMenu(user: AuthUser, storeId: string) {
    await this.assertStore(user, storeId);
    await assertIntegrationEnabled(this.db(), storeId, 'ifood');
    const i = await this.db()
      .selectFrom('ifoodIntegrations')
      .select(['merchantId', 'merchantName'])
      .where('storeId', '=', storeId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    if (!i) throw new BadRequestException('Ligue a integração com o iFood desta loja em Lojas > Integrações.');
    try {
      const catalogs = await IfoodClient.catalogs(i.merchantId);
      const main = catalogs.find((c) => c.context?.includes('DEFAULT')) ?? catalogs[0];
      if (!main) return { merchantName: i.merchantName, categories: [] };
      return { merchantName: i.merchantName, categories: await IfoodClient.categories(i.merchantId, main.catalogId) };
    } catch (e) {
      throw new BadRequestException(`Não foi possível ler o cardápio no iFood (${errText(e)}).`);
    }
  }

  private async assertOrder(user: AuthUser, orderId: string) {
    const visible = await this.database.withTenant(user, (trx: Trx) => trx.selectFrom('orders').select('id').where('id', '=', orderId).executeTakeFirst());
    if (!visible) throw new NotFoundException('Pedido não encontrado');
  }

  async retryOrder(user: AuthUser, orderId: string) {
    await this.assertOrder(user, orderId);
    await this.db()
      .updateTable('ifoodOrders')
      .set({ syncPending: true, syncAttempts: 0, nextSyncAt: new Date(), lastError: null })
      .where('orderId', '=', orderId)
      .where('tenantId', '=', user.tenantId)
      .execute();
    return { ok: true };
  }

  /** Resposta da loja ao pedido de cancelamento do cliente. */
  async answerDispute(user: AuthUser, orderId: string, accept: boolean, reason?: string) {
    await this.assertOrder(user, orderId);
    const row = await this.db()
      .selectFrom('ifoodOrders')
      .select(['disputeId', 'disputeAnswered'])
      .where('orderId', '=', orderId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    if (!row?.disputeId || row.disputeAnswered) throw new BadRequestException('Não há pedido de cancelamento aguardando resposta');
    try {
      if (accept) await IfoodClient.acceptDispute(row.disputeId);
      else await IfoodClient.rejectDispute(row.disputeId, clip(reason, 250) ?? 'O pedido já está sendo preparado.');
    } catch (e) {
      throw new BadRequestException(`O iFood não aceitou a resposta (${errText(e)}). Responda pelo Portal do Parceiro.`);
    }
    await this.db()
      .updateTable('ifoodOrders')
      .set({ disputeAnswered: accept ? 'accepted' : 'rejected' })
      .where('orderId', '=', orderId)
      .execute();
    // aceito: o iFood manda o cancelamento na próxima consulta e o pedido é cancelado aqui
    return { ok: true };
  }
}
