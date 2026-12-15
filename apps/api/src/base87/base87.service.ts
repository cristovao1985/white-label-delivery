import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { CatalogService, type PlacedOrder } from '../catalog/catalog.service';
import type { AuthUser } from '../common/auth-user';
import { assertIntegrationEnabled, integrationEnabled } from '../common/integration-access';
import { normalizePhone, phoneVariants } from '../common/phone';
import { seal, unseal } from '../common/secret-box';
import { DatabaseService, Trx } from '../db/database.service';
import type { OrderChannel, OrderStatus } from '../db/types';
import { OrdersService } from '../orders/orders.service';
import * as base87 from './base87.client';
import type { Base87ItemDto, Base87OrderDto, Base87SimulateDto } from './base87.dto';

export interface Base87Store {
  storeId: string;
  tenantId: string;
  tenantSlug: string;
  customDomain: string | null;
  storeSlug: string;
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** "cadê meu pedido?": só os mais recentes */
const RECENT_DAYS = 7;
const RECENT_MAX = 5;
/** pedidos destes canais só podem ser cancelados no app de onde vieram */
const MARKETPLACES: OrderChannel[] = ['ifood', 'ninety_nine_food', 'quero', 'rappi', 'aiqfome'];
const PAYMENTS = [
  { id: 'pix', label: 'Pix' },
  { id: 'cash', label: 'Dinheiro' },
  { id: 'credit_card', label: 'Cartão de crédito' },
  { id: 'debit_card', label: 'Cartão de débito' },
];

const statusText = (s: OrderStatus, type: string) =>
  ({
    placed: 'Recebido, aguardando a loja aceitar',
    preparing: 'Em preparo',
    dispatch: type === 'delivery' ? 'Saiu para entrega' : 'Pronto para retirar',
    completed: type === 'delivery' ? 'Entregue' : 'Concluído',
    cancelled: 'Cancelado',
  })[s];

const BAD_PHONE = { code: 'DADOS_INVALIDOS', message: 'Telefone inválido: envie com DDD, só números' };

/**
 * Telefone como o cliente digita no catálogo: DDD + número, sem o 55 e com o nono dígito
 * (o WhatsApp às vezes manda sem ele). Assim é o mesmo cadastro, com os mesmos cupons e selos.
 */
function localPhone(phone: string) {
  const full = normalizePhone(phone);
  if (!full) throw new BadRequestException(BAD_PHONE);
  return phoneVariants(full)
    .sort((a, b) => b.length - a.length)[0]
    .slice(2);
}

/**
 * Endereço público do cardápio da loja, igual ao do painel (apps/web/src/lib/catalog-link.ts):
 * domínio próprio do cliente ou, sem ele, o endereço da plataforma (APP_URL).
 */
function menuUrl(s: Base87Store) {
  const store = encodeURIComponent(s.storeSlug);
  if (s.customDomain) return `https://${s.customDomain}/${store}`;
  const app = (process.env.APP_URL || process.env.WEB_ORIGIN?.split(',')[0] || '').trim().replace(/\/$/, '');
  // sem https (ambiente local ou servidor mal configurado): melhor sem link do que um que não abre
  return app.startsWith('https://') ? `${app}/c/${encodeURIComponent(s.tenantSlug)}/${store}` : null;
}

const cart = (items: Base87ItemDto[]) => items.map((i) => ({ ...i, options: i.options ?? [] }));

@Injectable()
export class Base87Service {
  constructor(
    private readonly database: DatabaseService,
    private readonly catalog: CatalogService,
    private readonly orders: OrdersService,
  ) {}

  private get db() {
    return this.database.db;
  }

  // ------------------------------------------------------------ painel: conexão

  private async ownStore(user: AuthUser, storeId: string) {
    const store = await this.database.withTenant(user, (trx) => trx.selectFrom('stores').select(['id', 'name']).where('id', '=', storeId).executeTakeFirst());
    if (!store) throw new NotFoundException('Loja não encontrada');
    return store;
  }

  async getConfig(user: AuthUser, storeId: string) {
    await this.ownStore(user, storeId);
    const enabled = await integrationEnabled(this.db, storeId, 'base87');
    const c = await this.db
      .selectFrom('base87Connections')
      .select(['keyHash', 'company', 'connectedAt', 'lastUsedAt', 'lastError'])
      .where('storeId', '=', storeId)
      .where('tenantId', '=', user.tenantId)
      .executeTakeFirst();
    return {
      enabled,
      hasToken: !!c,
      connected: !!c?.keyHash,
      company: c?.company ?? null,
      connectedAt: c?.connectedAt ?? null,
      lastUsedAt: c?.lastUsedAt ?? null,
      lastError: c?.lastError ?? null,
    };
  }

  private async savedToken(storeId: string) {
    const row = await this.db.selectFrom('base87Connections').select(['tokenEnc', 'keyHash']).where('storeId', '=', storeId).executeTakeFirst();
    return { row, token: row ? unseal(row.tokenEnc, storeId) : null };
  }

  private async save(storeId: string, tenantId: string, row: { tokenEnc: string; lastError: string | null; keyHash?: string; company?: string | null; connectionId?: string | null; connectedAt?: Date }) {
    const set = { ...row, updatedAt: new Date() };
    await this.db
      .insertInto('base87Connections')
      .values({ storeId, tenantId, ...set })
      .onConflict((oc) => oc.column('storeId').doUpdateSet(set))
      .execute();
  }

  /** Cria uma chave nova só desta loja e entrega à Base87. Sem token no pedido, usa o que está guardado. */
  async connect(user: AuthUser, storeId: string, apiUrl: string, typed?: string) {
    const store = await this.ownStore(user, storeId);
    await assertIntegrationEnabled(this.db, storeId, 'base87');
    const saved = await this.savedToken(storeId);
    const token = typed?.trim() || saved.token;
    if (!token) throw new BadRequestException('Cole o token gerado na Base87');
    const key = `oxe_${randomBytes(32).toString('base64url')}`;
    const tokenEnc = seal(token, storeId);
    try {
      const r = await base87.connect(token, store, { url: apiUrl, key });
      await this.save(storeId, user.tenantId, {
        tokenEnc,
        keyHash: sha(key),
        company: r.empresa?.slice(0, 200) ?? null,
        connectionId: r.conexaoId?.slice(0, 100) ?? null,
        connectedAt: new Date(),
        lastError: null,
      });
    } catch (e) {
      if (!(e instanceof base87.Base87Error)) throw e;
      // "não liberada" pode voltar: guarda o token para tentar de novo sem colar (sem mexer numa conexão que já funciona)
      if (e.status === 403 && !saved.row?.keyHash) await this.save(storeId, user.tenantId, { tokenEnc, lastError: e.message });
      // sempre 400: um 401 da Base87 não pode parecer login vencido no painel
      throw new BadRequestException(e.message);
    }
    return this.getConfig(user, storeId);
  }

  /** Pergunta à Base87 se esta loja continua ligada. */
  async check(user: AuthUser, storeId: string) {
    await this.ownStore(user, storeId);
    const { row, token } = await this.savedToken(storeId);
    if (!row) throw new NotFoundException('Esta loja não está conectada à Base87');
    let lastError: string | null = null;
    let company: string | undefined;
    if (!token) lastError = 'Não deu para ler o token guardado. Cole o token de novo.';
    else {
      try {
        const s = await base87.status(token);
        company = s.empresa?.slice(0, 200);
        if (!s.conectada || s.loja?.id !== storeId) lastError = 'A Base87 não tem esta loja conectada. Conecte de novo.';
      } catch (e) {
        if (!(e instanceof base87.Base87Error)) throw e;
        lastError = e.message;
      }
    }
    await this.db
      .updateTable('base87Connections')
      .set({ lastError, ...(company ? { company } : {}), updatedAt: new Date() })
      .where('storeId', '=', storeId)
      .execute();
    return this.getConfig(user, storeId);
  }

  /** Apaga a chave (para de valer na hora) e o token guardado. */
  async disconnect(user: AuthUser, storeId: string) {
    await this.ownStore(user, storeId);
    await this.db.deleteFrom('base87Connections').where('storeId', '=', storeId).where('tenantId', '=', user.tenantId).execute();
    return this.getConfig(user, storeId);
  }

  // ------------------------------------------------------------ painel: cancelamento pedido pelo cliente

  async answerCancel(user: AuthUser, orderId: string, accept: boolean) {
    const reason = await this.database.withTenant(user, async (trx) => {
      const req = await trx
        .selectFrom('base87Orders')
        .select(['cancelReason', 'cancelAnswer'])
        .where('orderId', '=', orderId)
        .where('cancelRequestedAt', 'is not', null)
        .executeTakeFirst();
      if (!req) throw new NotFoundException('O cliente não pediu para cancelar este pedido');
      if (req.cancelAnswer) throw new ConflictException('Este pedido de cancelamento já foi respondido');
      return req.cancelReason;
    });
    // cancela primeiro: se não puder mais (já concluído), o pedido do cliente continua sem resposta
    if (accept) await this.orders.setStatus(user, orderId, 'cancelled', `Cliente pediu pelo WhatsApp${reason ? `: ${reason}` : ''}`);
    await this.database.withTenant(user, async (trx) => {
      await trx
        .updateTable('base87Orders')
        .set({ cancelAnswer: accept ? 'accepted' : 'refused', cancelAnsweredAt: new Date() })
        .where('orderId', '=', orderId)
        .execute();
      await this.touch(trx, orderId);
    });
    return this.orders.get(user, orderId);
  }

  /** Mexe no pedido só para os quadros abertos se atualizarem. */
  private touch(trx: Trx, orderId: string) {
    return trx.updateTable('orders').set({ updatedAt: new Date() }).where('id', '=', orderId).execute();
  }

  // ------------------------------------------------------------ Base87 -> Oxe

  /** A chave diz qual é a loja; nada do endereço ou do corpo muda isso. */
  async authenticate(header: unknown): Promise<Base87Store> {
    const [type, key] = String(header ?? '').split(' ');
    const denied = () => new HttpException({ code: 'CHAVE_INVALIDA', message: 'Chave inválida ou desligada. Conecte a loja de novo na Oxe.' }, 401);
    if (type !== 'Bearer' || !key || key.length > 200) throw denied();
    const c = await this.db
      .selectFrom('base87Connections as c')
      .innerJoin('tenants as t', 't.id', 'c.tenantId')
      .select(['c.storeId', 'c.tenantId', 't.slug as tenantSlug', 't.customDomain'])
      .where('c.keyHash', '=', sha(key))
      .where('t.isActive', '=', true)
      .executeTakeFirst();
    if (!c) throw denied();
    const store = await this.database.withTenant({ tenantId: c.tenantId }, (trx) =>
      trx.selectFrom('stores').select('slug').where('id', '=', c.storeId).where('isActive', '=', true).executeTakeFirst(),
    );
    if (!store || !(await integrationEnabled(this.db, c.storeId, 'base87')))
      throw new HttpException({ code: 'NAO_LIBERADA', message: 'Esta loja não está liberada para usar a Base87.' }, 403);
    // "última chamada" na tela da loja; grava no máximo uma vez por minuto
    await this.db
      .updateTable('base87Connections')
      .set({ lastUsedAt: new Date() })
      .where('storeId', '=', c.storeId)
      .where((eb) => eb.or([eb('lastUsedAt', 'is', null), eb('lastUsedAt', '<', sql<Date>`now() - interval '1 minute'`)]))
      .execute();
    return { ...c, storeSlug: store.slug };
  }

  /** Só enxerga a loja da chave (regra aplicada também pelo banco). */
  private inStore<T>(s: Base87Store, fn: (trx: Trx) => Promise<T>) {
    return this.database.withTenant({ tenantId: s.tenantId, storeIds: [s.storeId] }, fn);
  }

  async store(s: Base87Store) {
    const m = await this.catalog.getStoreMenu(s.tenantSlug, s.storeSlug);
    const t = m.store;
    return {
      id: s.storeId,
      name: t.name,
      phone: t.phone,
      menuUrl: menuUrl(s),
      address: { street: t.street, number: t.number, neighborhood: t.neighborhood, city: t.city, state: t.state },
      timezone: t.timezone,
      isOpenNow: t.isOpenNow,
      /** weekday: 0 = domingo */
      openingHours: t.openingHours,
      types: [...(t.acceptsDelivery ? ['delivery'] : []), ...(t.acceptsPickup ? ['pickup'] : []), ...(t.acceptsDineIn ? ['dine_in'] : [])],
      deliveryMinutes: { min: t.deliveryTimeMin, max: t.deliveryTimeMax },
      pickupMinutes: { min: t.pickupTimeMin, max: t.pickupTimeMax },
      minOrderCents: t.minOrderCents,
      neighborhoods: m.neighborhoods,
      paymentMethods: PAYMENTS,
      coupons: m.coupons,
    };
  }

  async menu(s: Base87Store) {
    const m = await this.catalog.getStoreMenu(s.tenantSlug, s.storeSlug);
    const categories = m.categories.map((c) => {
      const common = { id: c.id, name: c.name, description: c.description, kind: c.kind };
      if (!('sizes' in c) || !c.sizes)
        return {
          ...common,
          products: c.products.map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description,
            serves: p.serves,
            isAvailable: p.isAvailable,
            priceCents: p.promoPriceCents ?? p.priceCents,
            regularPriceCents: p.promoPriceCents == null ? null : p.priceCents,
            /** preço e quantidade por 100 g */
            soldByWeight: p.soldByWeight,
            optionGroupIds: p.optionGroupIds,
          })),
        };
      return {
        ...common,
        itemLabel: c.itemLabel,
        choiceLabel: c.choiceLabel,
        sizes: c.sizes,
        optionGroupIds: c.categoryGroupIds ?? [],
        flavors: c.products.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          isAvailable: p.isAvailable,
          /** id do tamanho -> preço; tamanho ausente = não vende nele */
          priceCentsBySize: 'sizePrices' in p ? p.sizePrices : {},
        })),
      };
    });
    const used = new Set(categories.flatMap((c) => ('products' in c ? c.products.flatMap((p) => p.optionGroupIds) : c.optionGroupIds)));
    return {
      /** pizza com mais de um sabor: cobra o sabor mais caro (highest) ou a média (average) */
      pizzaPricing: m.store.pizzaPricing,
      categories,
      optionGroups: m.optionGroups
        .filter((g) => used.has(g.id))
        .map((g) => ({
          ...g,
          options: g.options.map(({ sizePrices, ...o }) => ({ ...o, ...(Object.keys(sizePrices).length ? { priceCentsBySize: sizePrices } : {}) })),
        })),
    };
  }

  simulate(s: Base87Store, dto: Base87SimulateDto) {
    return this.catalog.simulateOrder(s.tenantSlug, s.storeSlug, {
      ...dto,
      items: cart(dto.items),
      customer: { name: dto.customer?.name ?? 'Cliente', phone: dto.customer ? localPhone(dto.customer.phone) : undefined },
      address: dto.address ? { ...dto.address, street: dto.address.street ?? '-', number: dto.address.number ?? '-' } : undefined,
    });
  }

  place(s: Base87Store, idempotencyKey: string, dto: Base87OrderDto): Promise<PlacedOrder> {
    return this.catalog.placeOrder(
      s.tenantSlug,
      s.storeSlug,
      { ...dto, items: cart(dto.items), customer: { name: dto.customer.name, phone: localPhone(dto.customer.phone) } },
      {
        channel: 'whatsapp',
        source: 'base87',
        existing: async (trx) => {
          // duas chamadas iguais ao mesmo tempo: a segunda espera a primeira gravar (o índice único garante no banco)
          await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`base87:${s.storeId}:${idempotencyKey}`}, 0))`.execute(trx);
          const row = await trx
            .selectFrom('base87Orders as b')
            .innerJoin('orders as o', 'o.id', 'b.orderId')
            .select(['o.id', 'o.number', 'o.totalCents'])
            .where('b.storeId', '=', s.storeId)
            .where('b.idempotencyKey', '=', idempotencyKey)
            .executeTakeFirst();
          return row ?? null;
        },
        created: async (trx, order) => {
          await trx.insertInto('base87Orders').values({ orderId: order.id, tenantId: s.tenantId, storeId: s.storeId, idempotencyKey }).execute();
        },
      },
    );
  }

  private orderQuery(trx: Trx, s: Base87Store) {
    return trx
      .selectFrom('orders as o')
      .leftJoin('base87Orders as b', 'b.orderId', 'o.id')
      .select([
        'o.id',
        'o.number',
        'o.status',
        'o.type',
        'o.placedAt',
        'o.scheduledFor',
        'o.estimatedDeliveryAt',
        'o.totalCents',
        'o.isPaid',
        'o.paymentMethod',
        'o.cancelReason',
        'b.cancelRequestedAt',
        'b.cancelAnswer',
      ])
      .where('o.storeId', '=', s.storeId);
  }

  private async present(trx: Trx, rows: Awaited<ReturnType<ReturnType<Base87Service['orderQuery']>['execute']>>) {
    if (!rows.length) return [];
    const items = await trx
      .selectFrom('orderItems')
      .select(['orderId', 'name', 'quantity', 'soldByWeight', 'totalCents'])
      .where(
        'orderId',
        'in',
        rows.map((r) => r.id),
      )
      .execute();
    return rows.map(({ cancelRequestedAt, cancelAnswer, ...o }) => ({
      ...o,
      statusText: statusText(o.status, o.type),
      /** pedido de cancelamento do cliente: pending, accepted, refused ou null */
      cancelRequest: cancelRequestedAt ? (o.status === 'cancelled' ? 'accepted' : (cancelAnswer ?? 'pending')) : null,
      items: items.filter((i) => i.orderId === o.id).map(({ orderId: _o, ...i }) => i),
    }));
  }

  private notFound() {
    return new NotFoundException({ code: 'PEDIDO_NAO_ENCONTRADO', message: 'Não encontrei esse pedido nesta loja.' });
  }

  order(s: Base87Store, id: string) {
    return this.inStore(s, async (trx) => {
      const rows = await this.orderQuery(trx, s).where('o.id', '=', id).execute();
      if (!rows.length) throw this.notFound();
      return (await this.present(trx, rows))[0];
    });
  }

  /** Pedidos recentes do telefone, por qualquer canal (o cliente pode ter pedido pelo catálogo). */
  byPhone(s: Base87Store, phone: string) {
    const full = normalizePhone(phone);
    if (!full) throw new BadRequestException(BAD_PHONE);
    const numbers = phoneVariants(full).flatMap((p) => [p, p.slice(2)]);
    return this.inStore(s, async (trx) => {
      const rows = await this.orderQuery(trx, s)
        .where('o.customerPhone', 'in', numbers)
        .where('o.placedAt', '>', new Date(Date.now() - RECENT_DAYS * 86_400_000))
        .orderBy('o.placedAt', 'desc')
        .limit(RECENT_MAX)
        .execute();
      return { orders: await this.present(trx, rows) };
    });
  }

  /** O cliente pede; quem decide é a loja, no painel. */
  async requestCancel(s: Base87Store, id: string, reason?: string) {
    await this.inStore(s, async (trx) => {
      const o = await trx.selectFrom('orders').select(['status', 'channel']).where('id', '=', id).where('storeId', '=', s.storeId).forUpdate().executeTakeFirst();
      if (!o) throw this.notFound();
      if (o.status === 'cancelled') return;
      const no = (code: string, message: string) => new ConflictException({ code, message });
      if (MARKETPLACES.includes(o.channel)) throw no('CANCELAR_NO_APP', 'Esse pedido foi feito por outro aplicativo. O cancelamento é feito por lá.');
      if (o.status === 'completed') throw no('JA_FINALIZADO', 'Esse pedido já foi finalizado e não pode mais ser cancelado.');
      if (o.status === 'dispatch') throw no('JA_EM_PREPARO', 'O pedido já ficou pronto. Para cancelar agora, fale direto com a loja.');
      if (o.status === 'preparing') throw no('JA_EM_PREPARO', 'O pedido já está em preparo. Para cancelar agora, fale direto com a loja.');
      const now = { cancelRequestedAt: new Date(), cancelReason: reason?.trim() || null };
      const r = await trx
        .insertInto('base87Orders')
        .values({ orderId: id, tenantId: s.tenantId, storeId: s.storeId, ...now })
        // pedir de novo não apaga a resposta da loja nem repete o aviso
        .onConflict((oc) => oc.column('orderId').doUpdateSet(now).where('base87Orders.cancelRequestedAt', 'is', null))
        .executeTakeFirst();
      if (r.numInsertedOrUpdatedRows) await this.touch(trx, id);
    });
    return this.order(s, id);
  }
}
