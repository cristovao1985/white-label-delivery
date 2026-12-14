import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import type { PaymentMethod } from '../db/types';
import { assertIntegrationEnabled, integrationEnabled } from '../common/integration-access';
import { syncDeliveryOnStatus } from '../deliveries/delivery-sync';
import { type NnCourier,
  NinetyNineClient,
  NinetyNineError,
  TOKEN_EXPIRED,
  TOKEN_MISSING,
  ninetyNineConfigured,
  parseBig,
  pickCancelReason,
  validWebhookSign,
  type NnItem,
  type NnOrder,
  type NnSubItem,
} from './ninety-nine.client';

const SYNC_MS = 10_000;
const MAX_ATTEMPTS = 10;
const LOCK_SYNC = 74_099_002;
/** a 99 cancela o pedido não aceito em 5 min; o pedido de cancelamento do cliente também vale 5 min */
const APPLY_MS = 5 * 60_000;

type Integration = { id: string; tenantId: string; storeId: string; appShopId: string; autoAccept: boolean };

const STEP = { placed: 0, preparing: 1, dispatch: 2, completed: 3, cancelled: -1 } as const;

const clip = (s: unknown, n: number) => (typeof s === 'string' || typeof s === 'number' ? String(s) : '').trim().slice(0, n) || null;
const int = (v: unknown) => Math.round(Number(v ?? 0)) || 0;
const money = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const unix = (s: unknown) => (Number(s) > 0 ? new Date(Number(s) * 1000) : null);

/** pay_channel da 99 → forma de pagamento daqui (pagamento fora do app) */
function offlineMethod(channel: number): PaymentMethod | null {
  if (channel === 153) return 'cash';
  if ([154, 262].includes(channel)) return 'credit_card';
  if (channel === 263) return 'debit_card';
  if ([264, 257, 258, 259, 260].includes(channel)) return 'voucher';
  if ([212, 280].includes(channel)) return 'pix';
  return null;
}

const CHANNEL_LABEL: Record<number, string> = {
  150: 'Cartão',
  153: 'Dinheiro',
  154: 'Maquininha',
  190: '99Pay',
  120: 'Carteira 99Food',
  212: 'Pix',
  280: 'Pix',
  229: 'NuPay',
  234: 'Apple Pay',
  235: 'Apple Pay',
  257: 'Vale Pluxee',
  258: 'Vale Ticket',
  259: 'Vale VR',
  260: 'Vale Alelo',
  262: 'Crédito na maquininha',
  263: 'Débito na maquininha',
  264: 'Vale na maquininha',
  272: 'Google Pay',
  273: 'Google Pay',
};

@Injectable()
export class NinetyNineService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('99Food');
  private timer: NodeJS.Timeout | null = null;
  private busy = false;

  constructor(private readonly database: DatabaseService) {}

  private db() {
    return this.database.db;
  }

  onModuleInit() {
    if (process.env.NINETY_NINE_WORKER === 'off' || !ninetyNineConfigured()) return;
    this.timer = setInterval(() => void this.tick(), SYNC_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.db()
        .transaction()
        .execute(async (trx) => {
          const { rows } = await sql<{ ok: boolean }>`SELECT pg_try_advisory_xact_lock(${LOCK_SYNC}) AS ok`.execute(trx);
          if (rows[0]?.ok) await this.syncDue();
        });
    } catch (e) {
      this.logger.error(`Rodada de avisos falhou: ${errText(e)}`);
    } finally {
      this.busy = false;
    }
  }

  // ------------------------------------------------------------------ token da loja

  /** auth_token da loja: o guardado, ou um novo pedido à 99 (renova se venceu). */
  private async token(integrationId: string, force = false): Promise<string> {
    const i = await this.db()
      .selectFrom('ninetyNineIntegrations')
      .select(['appShopId', 'authToken', 'tokenExpiresAt', 'tokenRefreshAt'])
      .where('id', '=', integrationId)
      .executeTakeFirstOrThrow();
    if (!force && i.authToken && (!i.tokenExpiresAt || i.tokenExpiresAt.getTime() > Date.now() + 5 * 60_000)) return i.authToken;
    let t: { auth_token: string; token_expiration_time: number };
    try {
      t = await NinetyNineClient.getToken(i.appShopId);
      // a 99 às vezes devolve o mesmo token vencido: renova
      if (force && t.auth_token === i.authToken) throw new NinetyNineError(TOKEN_EXPIRED, 'Token vencido');
    } catch (e) {
      if (!(e instanceof NinetyNineError) || e.errno !== TOKEN_EXPIRED) throw e;
      if (!i.tokenRefreshAt || i.tokenRefreshAt.getTime() < Date.now() - 2 * 60_000) {
        await NinetyNineClient.refreshToken(i.appShopId);
        await this.db().updateTable('ninetyNineIntegrations').set({ tokenRefreshAt: new Date() }).where('id', '=', integrationId).execute();
      }
      t = await NinetyNineClient.getToken(i.appShopId);
    }
    await this.db()
      .updateTable('ninetyNineIntegrations')
      .set({ authToken: t.auth_token, tokenExpiresAt: unix(t.token_expiration_time) })
      .where('id', '=', integrationId)
      .execute();
    return t.auth_token;
  }

  /** Chama a 99 com o token da loja; token vencido: pega outro e tenta uma vez mais. */
  private async withToken<T>(integrationId: string, fn: (token: string) => Promise<T>): Promise<T> {
    try {
      return await fn(await this.token(integrationId));
    } catch (e) {
      if (!(e instanceof NinetyNineError) || ![TOKEN_EXPIRED, TOKEN_MISSING, 10100].includes(e.errno)) throw e;
      return fn(await this.token(integrationId, true));
    }
  }

  // ------------------------------------------------------------------ webhook

  /**
   * Aviso da 99 (pedido novo, cancelado, concluído, pedido de cancelamento do cliente, loja ligada...).
   * Responde em até 6 s com errno 0; com errno diferente, a 99 manda de novo mais tarde.
   */
  async handleWebhook(raw: Buffer | undefined, sign: string | undefined): Promise<{ errno: number; errmsg: string }> {
    if (!ninetyNineConfigured()) return { errno: 1, errmsg: 'integration not configured' };
    if (!raw?.length) return { errno: 1, errmsg: 'empty body' };
    if (!validWebhookSign(raw, sign)) {
      this.logger.warn('Aviso com assinatura inválida recusado');
      return { errno: 1, errmsg: 'invalid sign' };
    }
    let ev: { app_id?: string; app_shop_id?: string; type?: string; timestamp?: number; data?: any };
    try {
      ev = parseBig(raw.toString('utf8'));
      if (typeof ev.data === 'string') ev.data = parseBig(ev.data);
    } catch {
      return { errno: 1, errmsg: 'invalid json' };
    }
    if (String(ev.app_id ?? '') !== String(process.env.NINETY_NINE_APP_ID)) return { errno: 1, errmsg: 'unknown app' };

    const type = String(ev.type ?? '');
    const data = (ev.data ?? {}) as Record<string, any>;
    const nnOrderId = clip(data.order_id ?? data.order_info?.order_id, 30);
    const appShopId = clip(ev.app_shop_id ?? data.order_info?.shop?.app_shop_id, 80);
    const bodyHash = createHash('sha256').update(raw).digest('hex');

    // repetição de um aviso já tratado: só confirma
    const seen = await this.db().selectFrom('ninetyNineEvents').select(['id', 'error']).where('bodyHash', '=', bodyHash).executeTakeFirst();
    if (seen && !seen.error) return { errno: 0, errmsg: 'ok' };
    const eventId =
      seen?.id ??
      (
        await this.db()
          .insertInto('ninetyNineEvents')
          .values({ bodyHash, type, appShopId, nnOrderId, payload: raw.toString('utf8') })
          .onConflict((oc) => oc.column('bodyHash').doUpdateSet({ type }))
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;

    try {
      await this.handleEvent(type, appShopId, nnOrderId, data);
      await this.db().updateTable('ninetyNineEvents').set({ error: null }).where('id', '=', eventId).execute();
      return { errno: 0, errmsg: 'ok' };
    } catch (e) {
      const msg = errText(e);
      this.logger.warn(`Aviso ${type} (${nnOrderId ?? appShopId}): ${msg}`);
      await this.db().updateTable('ninetyNineEvents').set({ error: msg }).where('id', '=', eventId).execute();
      if (appShopId)
        await this.db().updateTable('ninetyNineIntegrations').set({ lastError: msg, lastErrorAt: new Date() }).where('appShopId', '=', appShopId).execute();
      return { errno: 1, errmsg: msg.slice(0, 100) };
    }
  }

  /** Loja ligada e liberada (aviso de loja desconhecida ou bloqueada é só confirmado). */
  private async integration(appShopId: string | null): Promise<Integration | null> {
    if (!appShopId) return null;
    const i = await this.db()
      .selectFrom('ninetyNineIntegrations as i')
      .innerJoin('storeIntegrationAccess as a', (j) => j.onRef('a.storeId', '=', 'i.storeId').on('a.ninetyNine', '=', true))
      .select(['i.id', 'i.tenantId', 'i.storeId', 'i.appShopId', 'i.autoAccept', 'i.isActive'])
      .where('i.appShopId', '=', appShopId)
      .executeTakeFirst();
    if (!i) return null;
    await this.db().updateTable('ninetyNineIntegrations').set({ lastEventAt: new Date() }).where('id', '=', i.id).execute();
    return i.isActive ? i : null;
  }

  private async handleEvent(type: string, appShopId: string | null, nnOrderId: string | null, data: Record<string, any>) {
    if (type === 'shopBindStatus') {
      const ids: string[] = (data.appShopIDList ?? []).map(String);
      const bound = String(data.bindStatus ?? '').toLowerCase() === 'bind';
      if (ids.length)
        await this.db()
          .updateTable('ninetyNineIntegrations')
          .set(bound ? { authToken: null, tokenExpiresAt: null, lastError: null } : { authToken: null, tokenExpiresAt: null, lastError: 'A loja foi desligada do nosso aplicativo na 99Food.', lastErrorAt: new Date() })
          .where('appShopId', 'in', ids)
          .execute();
      return;
    }
    if (!type.startsWith('order') || !nnOrderId) return; // loja aberta/fechada, fotos, cardápio: só confirma

    const i = await this.integration(appShopId);
    if (!i) return;
    const link = await this.db().selectFrom('ninetyNineOrders').select(['orderId']).where('nnOrderId', '=', nnOrderId).executeTakeFirst();

    if (type === 'orderNew') {
      if (link) return;
      const q: NnOrder = data.order_info?.order_items ? data.order_info : await this.withToken(i.id, (t) => NinetyNineClient.orderDetail(t, nnOrderId));
      await this.importOrder(i, q);
      await this.db().updateTable('ninetyNineIntegrations').set({ lastOkAt: new Date(), lastError: null }).where('id', '=', i.id).execute();
      if (i.autoAccept) void this.tick();
      return;
    }
    if (!link) {
      // pedido que ainda não temos (aceito no tablet da 99 antes de chegar aqui, por exemplo): traz
      if (['orderConfirm', 'orderConfirmed', 'orderReady'].includes(type)) {
        await this.importOrder(i, await this.withToken(i.id, (t) => NinetyNineClient.orderDetail(t, nnOrderId)), true);
      }
      return;
    }
    if (type === 'orderCancel') return this.cancelFromApp(i, link.orderId, 'Cancelado pela 99Food');
    if (type === 'orderConfirm' || type === 'orderConfirmed') return this.moveFromApp(i, link.orderId, 'preparing', { confirmedAt: new Date() });
    if (type === 'orderFinish') return this.moveFromApp(i, link.orderId, 'completed', {});
    if (type === 'orderCancelApply') {
      await this.db()
        .updateTable('ninetyNineOrders')
        .set({
          cancelApplyId: clip(data.apply_id, 30),
          cancelApplyReason: clip(data.apply_reason, 300) ?? 'O cliente pediu para cancelar o pedido.',
          cancelApplyUntil: sql`coalesce(CASE WHEN cancel_apply_id = ${clip(data.apply_id, 30)} THEN cancel_apply_until END, ${new Date(Date.now() + APPLY_MS)}::timestamptz)`,
          cancelApplyAnswered: sql`CASE WHEN cancel_apply_id = ${clip(data.apply_id, 30)} THEN cancel_apply_answered END`,
        })
        .where('orderId', '=', link.orderId)
        .execute();
    }
    // orderReady, orderPartialCancel, reembolso: nada a fazer aqui
  }

  /** Itens da 99: opções e opções das opções viram adicionais. */
  private optionsOf(list: NnSubItem[] | undefined, prefix = '') {
    const out: { groupName: string; name: string; unitPriceCents: number; quantity: number }[] = [];
    for (const s of list ?? []) {
      const name = clip(s.name, 120) ?? 'Opção';
      out.push({ groupName: clip(prefix || 'Opções', 80)!, name, unitPriceCents: int(s.sku_price), quantity: Math.max(1, int(s.amount) || 1) });
      if (s.sub_item_list?.length) out.push(...this.optionsOf(s.sub_item_list, name));
    }
    return out;
  }

  private itemOf(it: NnItem) {
    const amount = Math.max(1, int(it.amount) || 1);
    const options = this.optionsOf(it.sub_item_list);
    const optionsCents = options.reduce((n, o) => n + o.unitPriceCents * o.quantity, 0);
    const total = it.total_price !== undefined ? int(it.total_price) : (int(it.sku_price) + optionsCents) * amount;
    const grams = String(it.sales_type ?? '').toLowerCase() === 'weight' ? int(it.weight) : 0;
    // por peso, de 100 em 100 g: vira o fracionado daqui (quantidade = porções de 100 g, complementos uma vez)
    if (grams > 0 && grams % 100 === 0 && amount === 1) {
      const units = grams / 100;
      return {
        name: clip(it.name, 200) ?? 'Item',
        externalCode: clip(it.app_item_id, 80),
        quantity: units,
        soldByWeight: true,
        unitPriceCents: Math.round((total - optionsCents) / units),
        totalCents: total,
        notes: clip(it.remark, 500),
        options,
      };
    }
    return {
      name: clip(grams > 0 ? `${it.name ?? 'Item'} (${grams} g)` : it.name, 200) ?? 'Item',
      externalCode: clip(it.app_item_id, 80),
      quantity: amount,
      soldByWeight: false,
      unitPriceCents: Math.round(total / amount),
      totalCents: total,
      notes: clip(it.remark, 500),
      options,
    };
  }

  /** Cria o pedido daqui a partir do pedido da 99. */
  async importOrder(i: Integration, q: NnOrder, alreadyConfirmed = false) {
    const nnOrderId = String(q.order_id);
    return this.database.withTenant({ tenantId: i.tenantId }, async (trx) => {
      const store = await trx
        .selectFrom('stores')
        .select(['id', 'city', 'state', 'deliveryTimeMin', 'deliveryTimeMax', 'pickupTimeMin', 'pickupTimeMax'])
        .where('id', '=', i.storeId)
        .executeTakeFirstOrThrow();
      const deliveryType = int(q.delivery_type);
      const pickup = int(q.fulfillment_mode) === 1 || (q.delivery_type !== undefined && deliveryType === 0);
      const type = pickup ? 'pickup' : 'delivery';
      const byApp = !pickup && deliveryType === 1; // entregador da 99
      const p = q.price ?? {};
      const fees = p.others_fees ?? {};

      const items = (q.order_items ?? []).map((it) => this.itemOf(it));
      const subtotalCents = items.reduce((n, it) => n + it.totalCents, 0);

      // taxa de entrega só é da loja quando a loja entrega
      const deliveryFeeCents = type === 'delivery' && !byApp ? int(p.store_charged_delivery_price ?? int(p.delivery_price) + int(p.delivery_discount)) : 0;
      const extraFeeCents = int(p.meal_top_up_price ?? fees.meal_top_up_price) + int(fees.small_order_price);
      const discountCents = int(p.items_discount) + (deliveryFeeCents ? int(p.delivery_discount) : 0);
      const appPaysCents = (q.promotions ?? []).reduce((n, x) => n + Math.max(0, int(x.promo_discount) - int(x.shop_subside_price)), 0);
      const totalCents = Math.max(0, subtotalCents + deliveryFeeCents + extraFeeCents - discountCents);

      // pagamento: pago no app, ou o que falta cobrar
      const channel = int(q.pay_channel);
      const offline = int(q.pay_method) === 2 || int(q.pay_type) === 2;
      let paymentMethod: PaymentMethod | null = 'marketplace';
      let changeForCents: number | null = null;
      const toCollect = offline && !byApp ? int(p.customer_need_paying_money ?? totalCents) : 0;
      if (toCollect > 0) {
        paymentMethod = offlineMethod(channel) ?? (int(q.pay_type) === 2 ? 'cash' : null);
        const change = int(q.change_for);
        if (paymentMethod === 'cash' && change > toCollect) changeForCents = change;
      }
      const shopPaid = byApp ? int(p.shop_paid_money) : 0;

      const ra = q.receive_address ?? {};
      const name = clip([ra.first_name, ra.last_name].filter(Boolean).join(' ') || ra.name, 120) ?? 'Cliente 99Food';
      const state = clip(ra.state, 40);
      const deliveryAddress =
        type === 'delivery'
          ? {
              zipCode: clip(ra.postal_code ?? ra.postalCode, 12),
              street: clip(ra.street_name, 200) ?? clip(ra.poi_display_name, 200) ?? clip(ra.poi_address, 200) ?? '',
              number: clip(ra.street_number ?? ra.house_number, 20) ?? 's/n',
              complement: clip(ra.complement, 200),
              reference: clip(ra.reference, 200),
              neighborhood: clip(ra.district, 120) ?? '',
              city: clip(ra.city, 120) ?? store.city,
              state: state && state.length === 2 ? state.toUpperCase() : store.state,
            }
          : null;

      const index = q.order_index !== undefined ? int(q.order_index) : null;
      const notes = [
        `Pedido 99Food nº ${index ?? '—'} · ID ${nnOrderId}.`,
        clip(q.remark, 500),
        byApp ? 'Entrega feita pela 99Food.' : null,
        byApp && q.handover_code ? `Código para o entregador da 99: ${q.handover_code}.` : null,
        pickup && q.takeaway_code ? `Código de retirada do cliente: ${q.takeaway_code}.` : null,
        ra.virtual_phone_number ? `Telefone pela 99: ${ra.virtual_phone_number}${ra.locator ? `, ramal ${ra.locator}` : ''}.` : null,
        toCollect > 0 ? `Cobrar na entrega: ${money(toCollect)} (${CHANNEL_LABEL[channel] ?? 'pagamento na entrega'}).` : null,
        shopPaid > 0 ? `O entregador da 99 paga ${money(shopPaid)} na retirada.` : null,
        appPaysCents > 0 ? `Desconto pago pela 99: ${money(appPaysCents)}.` : null,
        q.need_cutlery ? 'Mandar talheres.' : null,
      ]
        .filter(Boolean)
        .join(' ');

      const accept = alreadyConfirmed || i.autoAccept;
      const { n: number } = await sql<{ n: number }>`SELECT next_order_number(${i.storeId}) AS n`.execute(trx).then((r) => r.rows[0]);
      const now = Date.now();
      const minutes = (m: number) => new Date(now + m * 60_000);
      const lat = Number(ra.poi_lat);
      const lng = Number(ra.poi_lng);
      // com a privacidade da 99, a coordenada vem arredondada (inteira): não serve para a rota
      const hasPoint = type === 'delivery' && Number.isFinite(lat) && Number.isFinite(lng) && !Number.isInteger(lat) && !Number.isInteger(lng);

      const order = await trx
        .insertInto('orders')
        .values({
          tenantId: i.tenantId,
          storeId: i.storeId,
          number,
          channel: 'ninety_nine_food',
          type,
          externalId: nnOrderId,
          externalDisplayId: index !== null ? String(index) : null,
          customerId: null, // a 99 não passa o telefone real: não dá para casar com o cadastro
          customerName: name,
          customerPhone: null,
          deliveryAddress: deliveryAddress ? JSON.stringify(deliveryAddress) : null,
          ...(hasPoint ? { deliveryLocation: sql<string>`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`, deliveryLocationSource: 'geocoded' } : {}),
          subtotalCents,
          deliveryFeeCents,
          extraFeeCents,
          discountCents,
          totalCents,
          paymentMethod,
          changeForCents,
          isPaid: toCollect <= 0,
          notes,
          status: accept ? 'preparing' : 'placed',
          preparingAt: accept ? new Date(now) : null,
          estimatedReadyAt: unix(q.expected_cook_eta) ?? minutes(type === 'delivery' ? store.deliveryTimeMin : store.pickupTimeMin),
          estimatedDeliveryAt: unix(q.expected_arrived_eta) ?? minutes(type === 'delivery' ? store.deliveryTimeMax : store.pickupTimeMax),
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
            soldByWeight: it.soldByWeight,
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
        .insertInto('ninetyNineOrders')
        .values({
          orderId: order.id,
          tenantId: i.tenantId,
          integrationId: i.id,
          nnOrderId,
          orderIndex: index,
          deliveryType: q.delivery_type !== undefined ? deliveryType : null,
          fulfillmentMode: q.fulfillment_mode !== undefined ? int(q.fulfillment_mode) : null,
          handoverCode: clip(q.handover_code, 20),
          takeawayCode: clip(q.takeaway_code, 20),
          virtualPhone: clip(ra.virtual_phone_number, 30),
          phoneLocator: clip(ra.locator, 20),
          raw: JSON.stringify(q),
          ...(alreadyConfirmed ? { confirmedAt: new Date() } : i.autoAccept ? { syncPending: true, nextSyncAt: new Date() } : {}),
        })
        .execute();
      return order.id;
    });
  }

  /** A 99 mudou a etapa (aceito no tablet dela, concluído): acompanha aqui sem mandar de volta. */
  private async moveFromApp(i: Integration, orderId: string, to: 'preparing' | 'completed', mark: { confirmedAt?: Date }) {
    await this.database.withTenant({ tenantId: i.tenantId }, async (trx) => {
      await sql`SELECT set_config('app.ninety_nine_sync', 'off', true)`.execute(trx);
      const o = await trx.selectFrom('orders').select(['status']).where('id', '=', orderId).forUpdate().executeTakeFirst();
      if (o && STEP[o.status] >= 0 && STEP[o.status] < STEP[to]) {
        await trx
          .updateTable('orders')
          .set({ status: to, ...(to === 'preparing' ? { preparingAt: new Date() } : {}) })
          .where('id', '=', orderId)
          .execute();
        await syncDeliveryOnStatus(trx, orderId, o.status, to);
      }
      if (mark.confirmedAt) await trx.updateTable('ninetyNineOrders').set({ confirmedAt: sql`coalesce(confirmed_at, now())` }).where('orderId', '=', orderId).execute();
    });
  }

  /** A 99 (ou o cliente) cancelou: cancela aqui sem mandar o cancelamento de volta. */
  private async cancelFromApp(i: Integration, orderId: string, reason: string) {
    await this.database.withTenant({ tenantId: i.tenantId }, async (trx) => {
      await sql`SELECT set_config('app.ninety_nine_sync', 'off', true)`.execute(trx);
      const o = await trx.selectFrom('orders').select(['status']).where('id', '=', orderId).forUpdate().executeTakeFirst();
      if (o && o.status !== 'cancelled' && o.status !== 'completed') {
        await trx.updateTable('orders').set({ status: 'cancelled', cancelReason: reason }).where('id', '=', orderId).execute();
        await syncDeliveryOnStatus(trx, orderId, o.status, 'cancelled');
      }
      await trx
        .updateTable('ninetyNineOrders')
        .set({
          cancelledAt: new Date(),
          syncPending: false,
          lastError: null,
          cancelApplyAnswered: sql`CASE WHEN cancel_apply_id IS NOT NULL THEN coalesce(cancel_apply_answered, 'accepted') END`,
        })
        .where('orderId', '=', orderId)
        .execute();
    });
  }

  // ------------------------------------------------------------------ status indo para a 99

  async syncDue() {
    const due = await this.db()
      .selectFrom('ninetyNineOrders as o')
      .innerJoin('ninetyNineIntegrations as i', 'i.id', 'o.integrationId')
      .select([
        'o.orderId',
        'o.tenantId',
        'o.integrationId',
        'o.nnOrderId',
        'o.deliveryType',
        'o.fulfillmentMode',
        'o.confirmedAt',
        'o.readyAt',
        'o.deliveredAt',
        'o.cancelledAt',
        'o.dispatchedAt',
        'o.syncAttempts',
        'i.isActive',
        'i.autoAccept',
      ])
      .where('o.syncPending', '=', true)
      .where('o.nextSyncAt', '<=', new Date())
      .orderBy('o.nextSyncAt')
      .limit(30)
      .execute();
    for (const row of due) {
      if (!row.isActive) continue;
      await this.syncOne(row);
    }
  }

  /** Manda as etapas que faltam: aceito → pronto → entregue/retirado (ou o cancelamento). */
  private async syncOne(row: {
    orderId: string;
    tenantId: string;
    integrationId: string;
    nnOrderId: string;
    deliveryType: number | null;
    fulfillmentMode: number | null;
    confirmedAt: Date | null;
    readyAt: Date | null;
    deliveredAt: Date | null;
    cancelledAt: Date | null;
    dispatchedAt: Date | null;
    syncAttempts: number;
    autoAccept: boolean;
  }) {
    const order = await this.database.withTenant({ tenantId: row.tenantId }, (trx) =>
      trx.selectFrom('orders').select(['status', 'type', 'cancelReason']).where('id', '=', row.orderId).executeTakeFirst(),
    );
    if (!order) return;
    const id = row.nnOrderId;
    const pickup = order.type === 'pickup' || row.fulfillmentMode === 1;
    const selfDelivery = !pickup && row.deliveryType === 2;
    const done = (col: 'confirmedAt' | 'readyAt' | 'dispatchedAt' | 'deliveredAt' | 'cancelledAt') =>
      this.db().updateTable('ninetyNineOrders').set({ [col]: new Date() }).where('orderId', '=', row.orderId).execute();
    try {
      await this.withToken(row.integrationId, async (t) => {
        if (order.status === 'cancelled') {
          if (!row.cancelledAt) {
            await NinetyNineClient.cancel(t, id, pickCancelReason(order.cancelReason, selfDelivery), clip(order.cancelReason, 200));
            await done('cancelledAt');
          }
          return;
        }
        const step = order.status === 'placed' && row.autoAccept ? 1 : STEP[order.status];
        if (step >= 1 && !row.confirmedAt) {
          await NinetyNineClient.confirm(t, id);
          await done('confirmedAt');
          row.confirmedAt = new Date();
        }
        if (step >= 2 && !row.readyAt) {
          await NinetyNineClient.ready(t, id);
          await done('readyAt');
        }
        // entrega da loja: saiu para entrega, com o entregador
        if (step >= 2 && selfDelivery && !row.dispatchedAt) {
          await NinetyNineClient.selfDispatch(t, id, await this.courierFor(row.tenantId, row.orderId));
          await done('dispatchedAt');
        }
        // concluído: retirada e entrega da loja são avisadas; a entrega da 99 a própria 99 encerra
        if (step >= 3 && !row.deliveredAt && (pickup || selfDelivery)) {
          if (pickup) await NinetyNineClient.pickedUp(t, id);
          else await NinetyNineClient.delivered(t, id);
          await done('deliveredAt');
        }
      });
      await this.db().updateTable('ninetyNineOrders').set({ syncPending: false, syncAttempts: 0, lastError: null, nextSyncAt: null }).where('orderId', '=', row.orderId).execute();
    } catch (e) {
      const attempts = row.syncAttempts + 1;
      const giveUp = attempts >= MAX_ATTEMPTS || (e instanceof NinetyNineError && e.errno > 0 && attempts >= 3);
      const waitMs = Math.min(15_000 * 2 ** (attempts - 1), 10 * 60_000);
      await this.db()
        .updateTable('ninetyNineOrders')
        .set({ syncAttempts: attempts, lastError: errText(e), syncPending: !giveUp, nextSyncAt: giveUp ? null : new Date(Date.now() + waitMs) })
        .where('orderId', '=', row.orderId)
        .execute();
    }
  }

  /** Entregador do pedido (ou a própria loja, quando ninguém foi escolhido) para o aviso à 99. */
  private async courierFor(tenantId: string, orderId: string): Promise<NnCourier> {
    const { o, c } = await this.database.withTenant({ tenantId }, async (trx) => ({
      o: await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .select(['s.name as storeName', 's.phone as storePhone', 's.deliveryTimeMax', 'o.estimatedDeliveryAt'])
        .where('o.id', '=', orderId)
        .executeTakeFirstOrThrow(),
      // entregador da rota mais recente do pedido
      c: await trx
        .selectFrom('deliveryOrders as x')
        .innerJoin('deliveries as d', 'd.id', 'x.deliveryId')
        .innerJoin('couriers as c', 'c.id', 'd.courierId')
        .select(['c.name', 'c.phone', 'c.vehicle', 'c.vehiclePlate'])
        .where('x.orderId', '=', orderId)
        .orderBy('d.createdAt', 'desc')
        .executeTakeFirst(),
    }));
    const digits = (p: string | null) => {
      const d = (p ?? '').replace(/\D/g, '');
      return d.length > 11 && d.startsWith('55') ? d.slice(2) : d;
    };
    const phone = digits(c?.phone ?? null) || digits(o.storePhone);
    if (!phone) throw new Error('Cadastre o telefone da loja (ou escolha o entregador do pedido) para avisar a 99 da saída para entrega.');
    const now = new Date();
    const eta = o.estimatedDeliveryAt && o.estimatedDeliveryAt > now ? o.estimatedDeliveryAt : new Date(now.getTime() + Math.max(10, o.deliveryTimeMax || 40) * 60_000);
    return {
      name: clip(c?.name, 80) ?? clip(o.storeName, 80) ?? 'Entregador',
      phone,
      vehicle: c ? c.vehicle : null,
      plate: c ? clip(c.vehiclePlate, 15) : null,
      pickupAt: now,
      deliveryAt: eta,
    };
  }

  // ------------------------------------------------------------------ painel

  /** Cardápio da loja na 99, como vem de lá (a tela converte e confere antes de gravar). */
  async getMenu(user: AuthUser, storeId: string) {
    await this.assertStore(user, storeId);
    await assertIntegrationEnabled(this.db(), storeId, 'ninetyNine');
    const i = await this.db().selectFrom('ninetyNineIntegrations').select('id').where('storeId', '=', storeId).where('tenantId', '=', user.tenantId).executeTakeFirst();
    if (!i) throw new BadRequestException('Ligue a integração com a 99Food desta loja em Lojas > Integrações.');
    try {
      return await this.withToken(i.id, (t) => NinetyNineClient.menu(t));
    } catch (e) {
      throw new BadRequestException(`Não foi possível ler o cardápio na 99Food (${errText(e)}).`);
    }
  }

  private async assertStore(user: AuthUser, storeId: string) {
    const s = await this.database.withTenant(user, (trx) => trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst());
    if (!s) throw new NotFoundException('Loja não encontrada');
  }

  async getConfig(user: AuthUser, storeId: string) {
    await this.assertStore(user, storeId);
    const available = ninetyNineConfigured();
    const enabled = await integrationEnabled(this.db(), storeId, 'ninetyNine');
    const i = await this.db()
      .selectFrom('ninetyNineIntegrations')
      .select(['appShopId', 'shopName', 'isActive', 'autoAccept', 'lastEventAt', 'lastOkAt', 'lastError', 'lastErrorAt', 'updatedAt'])
      .where('storeId', '=', storeId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    // o código que a 99 usa para ligar a loja ao nosso aplicativo: o id da loja
    if (!i) return { available, enabled, configured: false as const, appShopId: storeId };
    const pending = await this.db()
      .selectFrom('ninetyNineOrders as o')
      .innerJoin('ninetyNineIntegrations as i', 'i.id', 'o.integrationId')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('i.storeId', '=', storeId)
      .where('o.lastError', 'is not', null)
      .executeTakeFirstOrThrow();
    return { available, enabled, configured: true as const, ...i, ordersWithError: pending.n };
  }

  /** Salva (e confere na 99 se a loja já está ligada ao nosso aplicativo). */
  async saveConfig(user: AuthUser, storeId: string, dto: { isActive: boolean; autoAccept: boolean }) {
    await this.assertStore(user, storeId);
    await assertIntegrationEnabled(this.db(), storeId, 'ninetyNine');
    if (!ninetyNineConfigured()) throw new BadRequestException('A integração com a 99Food ainda não está disponível nesta plataforma');
    let cur = await this.db()
      .selectFrom('ninetyNineIntegrations')
      .select(['id', 'shopName', 'authToken'])
      .where('storeId', '=', storeId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    if (!cur)
      cur = await this.db()
        .insertInto('ninetyNineIntegrations')
        .values({ tenantId: user.tenantId, storeId, appShopId: storeId, isActive: false, autoAccept: dto.autoAccept })
        .returning(['id', 'shopName', 'authToken'])
        .executeTakeFirstOrThrow();
    let shop: { shopId: string | null; shopName: string | null } = { shopId: null, shopName: cur.shopName };
    if (dto.isActive) {
      try {
        const s = await this.withToken(cur.id, (t) => NinetyNineClient.shopDetail(t));
        shop = { shopId: clip(s.shop_id, 30), shopName: clip(s.name, 120) };
      } catch (e) {
        if (e instanceof NinetyNineError && [TOKEN_MISSING, 10100].includes(e.errno))
          throw new BadRequestException(
            `A 99Food ainda não ligou esta loja ao nosso aplicativo. Passe o código ${storeId} para a 99 (ou autorize pelo link que o suporte enviou) e tente de novo.`,
          );
        if (e instanceof NinetyNineError && e.errno === 10005) throw new BadRequestException('A 99Food pede um intervalo entre as consultas. Aguarde 30 segundos e salve de novo.');
        throw new BadRequestException(`Não foi possível falar com a 99Food agora (${errText(e)}). Tente de novo.`);
      }
    }
    await this.db()
      .updateTable('ninetyNineIntegrations')
      .set({ isActive: dto.isActive, autoAccept: dto.autoAccept, updatedAt: new Date(), lastError: null, ...(shop.shopId ? { shopId: shop.shopId } : {}), shopName: shop.shopName })
      .where('id', '=', cur.id)
      .execute();
    return this.getConfig(user, storeId);
  }

  private async assertOrder(user: AuthUser, orderId: string) {
    const visible = await this.database.withTenant(user, (trx: Trx) => trx.selectFrom('orders').select('id').where('id', '=', orderId).executeTakeFirst());
    if (!visible) throw new NotFoundException('Pedido não encontrado');
  }

  async retryOrder(user: AuthUser, orderId: string) {
    await this.assertOrder(user, orderId);
    await this.db()
      .updateTable('ninetyNineOrders')
      .set({ syncPending: true, syncAttempts: 0, nextSyncAt: new Date(), lastError: null })
      .where('orderId', '=', orderId)
      .where('tenantId', '=', user.tenantId)
      .execute();
    return { ok: true };
  }

  /** Resposta da loja ao pedido de cancelamento do cliente. */
  async answerCancelApply(user: AuthUser, orderId: string, accept: boolean, reason?: string) {
    await this.assertOrder(user, orderId);
    const row = await this.db()
      .selectFrom('ninetyNineOrders')
      .select(['integrationId', 'nnOrderId', 'cancelApplyId', 'cancelApplyAnswered', 'cancelApplyUntil'])
      .where('orderId', '=', orderId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    if (!row?.cancelApplyId || row.cancelApplyAnswered) throw new BadRequestException('Não há pedido de cancelamento aguardando resposta');
    if (row.cancelApplyUntil && row.cancelApplyUntil.getTime() < Date.now()) throw new BadRequestException('O prazo para responder acabou: a 99 recusou o cancelamento.');
    try {
      await this.withToken(row.integrationId, (t) =>
        NinetyNineClient.answerCancelApply(t, row.nnOrderId, row.cancelApplyId!, accept, accept ? undefined : (clip(reason, 200) ?? 'preparing')),
      );
    } catch (e) {
      throw new BadRequestException(`A 99Food não aceitou a resposta (${errText(e)}). Responda pelo aplicativo da 99.`);
    }
    await this.db()
      .updateTable('ninetyNineOrders')
      .set({ cancelApplyAnswered: accept ? 'accepted' : 'rejected' })
      .where('orderId', '=', orderId)
      .execute();
    // aceito: a 99 manda o cancelamento (orderCancel) e o pedido é cancelado aqui
    return { ok: true };
  }
}
