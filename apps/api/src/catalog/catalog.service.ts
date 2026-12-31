import { BadRequestException, ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { byName } from '../common/by-name';
import { byTenantKey } from '../common/tenant-key';
import { sql } from 'kysely';
import { paymentsText } from '../common/voucher';
import { customerByPhone, saveCustomer, houseNumber } from '../common/customers';
import { DatabaseService, Trx } from '../db/database.service';
import { isOffDay } from '../common/sale-days';
import { isOpenAt, localParts, saleWeekdayAt } from '../stores/opening-hours';
import { activeProgram, loyaltyStatus } from '../loyalty/loyalty.module';
import { brandPhotos, photoPath } from '../photos/photo-path';
import { activePoints, applyReward, pointsBalance, publicPoints } from '../points/points';
import { routeDepartedAt, routeStarted } from '../deliveries/route-state';
import type { OrderChannel } from '../db/types';
import { PlaceOrderDto, ReviewDto } from './catalog.dto';
import { CartError, priceCart, startingCents } from './pricing';
import { loadPricingData } from './pricing-data';
import { insertOrderItems } from '../orders/order-items';
import { describeCoupon, evaluateCoupon } from '../coupons/coupon-rules';
import type { ValidateCouponDto } from '../coupons/coupons.dto';

const PUBLIC_STORE_COLUMNS = [
  'id',
  'name',
  'slug',
  'phone',
  'street',
  'number',
  'neighborhood',
  'city',
  'state',
  'timezone',
  'acceptsDelivery',
  'acceptsPickup',
  'acceptsDineIn',
  'deliveryTimeMin',
  'deliveryTimeMax',
  'pickupTimeMin',
  'pickupTimeMax',
  'minOrderCents',
  'isPaused',
  'pizzaPricing',
  'acceptsScheduled',
  'paymentMethods',
  'voucherBrands',
] as const;

const onlyDigits = (s: string) => s.replace(/\D/g, '');

// pedido agendado: horários de 30 em 30 minutos, até 7 dias à frente
const SLOT_MIN = 30;
const MAX_DAYS = 7;
const DAY_MS = 86_400_000;
type OrderType = 'delivery' | 'pickup' | 'dine_in';
type StoreTimes = { deliveryTimeMin: number; deliveryTimeMax: number; pickupTimeMin: number; pickupTimeMax: number };

/** Minutos até ficar pronto (ready) e até chegar/ser retirado (done), pela modalidade. */
const leadTimes = (store: StoreTimes, type: OrderType) =>
  type === 'delivery' ? { ready: store.deliveryTimeMin, done: store.deliveryTimeMax } : { ready: store.pickupTimeMin, done: store.pickupTimeMax };

/** Recusa com código, para quem chama por programa (atendente de IA) saber o motivo; as telas usam só a mensagem. */
const refuse = (code: string, message: string) => new UnprocessableEntityException({ statusCode: 422, code, message });

export interface PlacedOrder {
  id: string;
  number: number;
  totalCents: number;
}
export interface PlaceOrderOptions {
  channel?: 'catalog' | 'totem' | 'whatsapp';
  /** marca de quem lançou (nos canais que não são o catálogo) */
  source?: string;
  /** na mesma transação, antes de tudo: devolve o pedido que já existe (chamada repetida) */
  existing?: (trx: Trx) => Promise<PlacedOrder | null>;
  /** na mesma transação, depois de gravar */
  created?: (trx: Trx, order: PlacedOrder) => Promise<void>;
}
type OrderInput = Omit<PlaceOrderDto, 'paymentMethod' | 'customer'> & { paymentMethod?: PlaceOrderDto['paymentMethod']; customer: { name: string; phone?: string } };

const pad = (n: number) => String(n).padStart(2, '0');

/** Pedido de app que já tem avaliação própria. */
const REVIEWED_ELSEWHERE: OrderChannel[] = ['ifood', 'ninety_nine_food', 'quero', 'rappi', 'aiqfome'];

@Injectable()
export class CatalogService {
  constructor(private readonly database: DatabaseService) {}

  // ---------------------------------------------------------------- tenant

  /** Resolve o cliente white label pelo slug (subdomínio) ou pelo domínio próprio. */
  private async resolveTenant(key: string) {
    const tenant = await this.database.db
      .selectFrom('tenants')
      .select(['id', 'slug'])
      .where(byTenantKey(key))
      .where('isActive', '=', true)
      .executeTakeFirst();
    if (!tenant) throw new NotFoundException('Loja não encontrada');
    return tenant;
  }

  /** Fotos em base64 viram endereço (/fotos/…): a página não carrega a imagem junto. */
  private async branding(trx: Trx, tenantId: string, slug: string) {
    const b = await trx
      .selectFrom('tenantBranding')
      .select(['displayName', 'tagline', 'faviconUrl', 'primaryColor', 'secondaryColor', 'fontFamily', 'menuLayout', 'showPromos', 'showPopular'])
      .select([sql<string | null>`image_ref(logo_url)`.as('logoUrl'), sql<string | null>`image_ref(cover_url)`.as('coverUrl')])
      .where('tenantId', '=', tenantId)
      .executeTakeFirstOrThrow();
    return brandPhotos(slug, b);
  }

  private async hours(trx: Trx, storeIds: string[]) {
    if (!storeIds.length) return { shifts: [], special: [] };
    const [shifts, special] = await Promise.all([
      trx
        .selectFrom('storeOpeningHours')
        .select([
          'storeId',
          'weekday',
          sql<string>`to_char(opens_at, 'HH24:MI')`.as('opensAt'),
          sql<string>`to_char(closes_at, 'HH24:MI')`.as('closesAt'),
        ])
        .where('storeId', 'in', storeIds)
        .orderBy('weekday')
        .orderBy('opensAt')
        .execute(),
      trx
        .selectFrom('storeSpecialHours')
        .select([
          'storeId',
          sql<string>`to_char(date, 'YYYY-MM-DD')`.as('date'),
          'isClosed',
          sql<string | null>`to_char(opens_at, 'HH24:MI')`.as('opensAt'),
          sql<string | null>`to_char(closes_at, 'HH24:MI')`.as('closesAt'),
        ])
        .where('storeId', 'in', storeIds)
        .where('date', '>=', sql<Date>`current_date - 1`)
        .execute(),
    ]);
    return { shifts, special };
  }

  private isOpen(store: { id: string; timezone: string; isPaused: boolean }, h: Awaited<ReturnType<CatalogService['hours']>>) {
    if (store.isPaused) return false;
    return isOpenAt(
      new Date(),
      store.timezone,
      h.shifts.filter((s) => s.storeId === store.id),
      h.special.filter((s) => s.storeId === store.id),
    );
  }

  // ----------------------------------------------------------------- lojas

  async getTenant(key: string) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const [branding, stores] = await Promise.all([
        this.branding(trx, tenant.id, tenant.slug),
        trx.selectFrom('stores').select(PUBLIC_STORE_COLUMNS).where('isActive', '=', true).orderBy('name').execute(),
      ]);
      const h = await this.hours(trx, stores.map((s) => s.id));
      return {
        slug: tenant.slug,
        branding,
        stores: stores.map(({ id, timezone, ...s }) => ({ ...s, isOpenNow: this.isOpen({ id, timezone, isPaused: s.isPaused }, h) })),
      };
    });
  }

  // -------------------------------------------------------------- cardápio

  async getStoreMenu(key: string, storeSlug: string) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const store = await this.findStore(trx, storeSlug);
      const [branding, activeStores, h, categories, products, links, groups, options, neighborhoods] = await Promise.all([
        this.branding(trx, tenant.id, tenant.slug),
        trx.selectFrom('stores').select('id').where('isActive', '=', true).limit(2).execute(),
        this.hours(trx, [store.id]),
        trx
          .selectFrom('categories')
          .select(['id', 'name', 'description', 'kind', 'itemLabel', 'choiceLabel', sql<string | null>`image_ref(image_url)`.as('imageUrl')])
          .where('storeId', '=', store.id)
          .where('isActive', '=', true)
          .orderBy('sortOrder')
          .execute(),
        trx
          .selectFrom('products')
          .select(['id', 'categoryId', 'name', 'description', sql<string | null>`image_ref(image_url)`.as('imageUrl'), 'priceCents', 'promoPriceCents', 'badge', 'serves', 'isAvailable', 'saleDays', 'soldByWeight'])
          .where('storeId', '=', store.id)
          .where('showInCatalog', '=', true)
          .where('openPrice', '=', false)
          .orderBy('sortOrder')
          .execute(),
        trx
          .selectFrom('productOptionGroups as pog')
          .innerJoin('products as p', 'p.id', 'pog.productId')
          .select(['pog.productId', 'pog.groupId'])
          .where('p.storeId', '=', store.id)
          .orderBy('pog.sortOrder')
          .execute(),
        trx.selectFrom('optionGroups').select(['id', 'name', 'minSelect', 'maxSelect']).where('storeId', '=', store.id).execute(),
        trx
          .selectFrom('options as o')
          .innerJoin('optionGroups as g', 'g.id', 'o.groupId')
          .select(['o.id', 'o.groupId', 'o.name', 'o.description', 'o.priceCents', 'o.maxQuantity', 'o.isAvailable'])
          .where('g.storeId', '=', store.id)
          .orderBy('o.sortOrder')
          .execute(),
        store.acceptsDelivery
          ? trx
              .selectFrom('deliveryNeighborhoods')
              .select(['id', 'name', 'city', 'feeCents', 'minOrderCents', 'extraTimeMin'])
              .where('storeId', '=', store.id)
              .where('isActive', '=', true)
              .orderBy('name')
              .execute()
          : Promise.resolve([]),
      ]);

      // extras das categorias de pizza: tamanhos, preço por tamanho, bordas da categoria
      const pizzaIds = categories.filter((c) => c.kind === 'pizza').map((c) => c.id);
      const [sizes, sizePrices, catGroups, optionSizePrices] = pizzaIds.length
        ? await Promise.all([
            trx
              .selectFrom('categorySizes')
              .select(['id', 'categoryId', 'name', 'slices', 'maxFlavors'])
              .where('categoryId', 'in', pizzaIds)
              .orderBy('sortOrder')
              .execute(),
            trx
              .selectFrom('productSizePrices as psp')
              .innerJoin('categorySizes as s', 's.id', 'psp.sizeId')
              .select(['psp.productId', 'psp.sizeId', 'psp.priceCents', 'psp.promoPriceCents'])
              .where('s.categoryId', 'in', pizzaIds)
              .execute(),
            trx.selectFrom('categoryOptionGroups').select(['categoryId', 'groupId']).where('categoryId', 'in', pizzaIds).orderBy('sortOrder').execute(),
            trx
              .selectFrom('optionSizePrices as osp')
              .innerJoin('categorySizes as s', 's.id', 'osp.sizeId')
              .select(['osp.optionId', 'osp.sizeId', 'osp.priceCents'])
              .where('s.categoryId', 'in', pizzaIds)
              .execute(),
          ])
        : [[], [], [], []];
      // sizePrices = preço cobrado (a promoção, quando há); sizeRegularPrices = o normal, só dos tamanhos em promoção (aparece riscado)
      const pricesOf = (productId: string) =>
        Object.fromEntries(sizePrices.filter((x) => x.productId === productId).map((x) => [x.sizeId, x.promoPriceCents ?? x.priceCents]));
      const regularOf = (productId: string) =>
        Object.fromEntries(sizePrices.filter((x) => x.productId === productId && x.promoPriceCents != null).map((x) => [x.sizeId, x.priceCents]));

      // "Peça também" no carrinho: os mais vendidos da loja (60 dias) · cartão fidelidade da marca
      const [popular, loyalty, points] = await Promise.all([
        trx
          .selectFrom('orderItems as i')
          .innerJoin('orders as o', 'o.id', 'i.orderId')
          // pizza montada não tem product_id: cada sabor dela conta como vendido
          .innerJoinLateral(
            sql<{ productId: string }>`(
              SELECT i.product_id AS product_id WHERE i.product_id IS NOT NULL
              UNION ALL
              SELECT f.id::uuid FROM jsonb_array_elements_text(coalesce(i.pizza->'flavorIds', '[]'::jsonb)) AS f(id)
            )`.as('s'),
            (j) => j.onTrue(),
          )
          .select(['s.productId', sql<number>`sum(CASE WHEN i.sold_by_weight THEN 1 ELSE i.quantity END)::int`.as('sold')])
          .where('o.storeId', '=', store.id)
          .where('o.status', '<>', 'cancelled')
          .where('o.placedAt', '>', sql<Date>`now() - interval '60 days'`)
          .groupBy('s.productId')
          .orderBy('sold', 'desc')
          .limit(30)
          .execute(),
        activeProgram(trx),
        publicPoints(trx, store.id),
      ]);

      const groupIdsOf = (productId: string) => links.filter((l) => l.productId === productId).map((l) => l.groupId);
      const groupsOf = (productId: string) => groups.filter((g) => groupIdsOf(productId).includes(g.id)).map((g) => ({ ...g, options: options.filter((o) => o.groupId === g.id) }));

      // dias certos de venda: fora deles o produto não sai hoje (com agendamento, dá para pedir para o dia certo)
      const today = saleWeekdayAt(new Date(), store.timezone, h.shifts);
      const offToday = new Set(products.filter((p) => isOffDay(p.saleDays, today)).map((p) => p.id));

      const { id, ...publicStore } = store;
      return {
        tenantSlug: tenant.slug,
        // uma loja só: o link do cardápio dispensa o nome da unidade
        onlyStore: activeStores.length === 1,
        branding,
        store: {
          ...publicStore,
          isOpenNow: this.isOpen({ id, timezone: store.timezone, isPaused: store.isPaused }, h),
          openingHours: h.shifts.map(({ storeId: _s, ...rest }) => rest),
        },
        categories: categories
          .map((c) => ({
            ...c,
            imageUrl: photoPath('categoria', c.id, c.imageUrl),
            products: [...products]
              .sort(byName)
              .filter((p) => p.categoryId === c.id)
              .map(({ categoryId: _c, ...p }) => ({
                ...p,
                imageUrl: photoPath('produto', p.id, p.imageUrl),
                ...(offToday.has(p.id) ? { offToday: true, isAvailable: p.isAvailable && store.acceptsScheduled } : {}),
                optionGroupIds: groupIdsOf(p.id),
                // nenhuma opção paga (só escolher a carne...): o preço é fixo, sem "a partir de"
                ...(groupIdsOf(p.id).length && !groupsOf(p.id).some((g) => g.options.some((o) => o.isAvailable && o.priceCents > 0)) ? { hasPaidOptions: false } : {}),
                // preço só na escolha (tamanho...): o menor valor, para não aparecer R$ 0,00
                ...(c.kind !== 'pizza' && !(p.promoPriceCents ?? p.priceCents) && groupIdsOf(p.id).length ? { fromCents: startingCents(groupsOf(p.id)) } : {}),
                ...(c.kind === 'pizza' ? { sizePrices: pricesOf(p.id), sizeRegularPrices: regularOf(p.id) } : {}),
              }))
              // sabor de pizza sem preço em nenhum tamanho não aparece
              .filter((p) => c.kind !== 'pizza' || Object.keys(p.sizePrices ?? {}).length > 0),
            ...(c.kind === 'pizza'
              ? {
                  sizes: sizes.filter((x) => x.categoryId === c.id).map(({ categoryId: _x, ...x }) => x),
                  categoryGroupIds: catGroups.filter((g) => g.categoryId === c.id).map((g) => g.groupId),
                }
              : {}),
          }))
          .filter((c) => c.products.length > 0),
        optionGroups: groups.map((g) => ({
          ...g,
          options: options
            .filter((o) => o.groupId === g.id)
            .map(({ groupId: _g, ...o }) => ({
              ...o,
              sizePrices: Object.fromEntries(optionSizePrices.filter((x) => x.optionId === o.id).map((x) => [x.sizeId, x.priceCents])),
            })),
        })),
        neighborhoods,
        coupons: await this.publicCoupons(trx, id),
        popular: popular.map((p) => p.productId as string),
        loyalty: loyalty ? { ordersRequired: loyalty.ordersRequired, rewardCents: loyalty.rewardCents, minOrderCents: loyalty.minOrderCents } : null,
        points: points && { ...points, rewards: points.rewards.filter((r) => !r.productId || !offToday.has(r.productId) || store.acceptsScheduled) },
      };
    });
  }

  /** Cupons que a loja quer mostrar no catálogo (ativos, no prazo e com uso disponível). */
  private async publicCoupons(trx: Trx, storeId: string) {
    const now = new Date();
    const rows = await trx
      .selectFrom('coupons as c')
      .select([
        'c.code',
        'c.description',
        'c.type',
        'c.value',
        'c.maxDiscountCents',
        'c.minOrderCents',
        'c.firstOrderOnly',
        'c.endsAt',
        sql<boolean>`c.usage_limit IS NOT NULL AND (SELECT count(*) FROM orders o WHERE o.coupon_id = c.id AND o.status <> 'cancelled') >= c.usage_limit`.as('soldOut'),
      ])
      .where('c.isPublic', '=', true)
      .where('c.isActive', '=', true)
      .where((eb) => eb.or([eb('c.startsAt', 'is', null), eb('c.startsAt', '<=', now)]))
      .where((eb) => eb.or([eb('c.endsAt', 'is', null), eb('c.endsAt', '>', now)]))
      .where(sql<boolean>`(c.store_ids IS NULL OR cardinality(c.store_ids) = 0 OR ${storeId} = ANY (c.store_ids))`)
      .orderBy('c.createdAt', 'desc')
      .limit(5)
      .execute();
    return rows.filter((r) => !r.soldOut).map(({ soldOut: _s, ...c }) => ({ code: c.code, description: c.description, summary: describeCoupon(c), endsAt: c.endsAt }));
  }

  /** Botão "Aplicar" do cupom: prévia do desconto (o pedido confere tudo de novo ao ser gravado). */
  async validateCoupon(key: string, storeSlug: string, dto: ValidateCouponDto) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const store = await this.findStore(trx, storeSlug);
      const c = await evaluateCoupon(trx, {
        storeId: store.id,
        code: dto.code,
        subtotalCents: dto.subtotalCents,
        deliveryFeeCents: dto.type === 'delivery' ? dto.deliveryFeeCents : 0,
        orderType: dto.type,
        phone: dto.phone ? onlyDigits(dto.phone) || null : null,
      });
      // a regra vai junto para a tela recalcular o desconto quando o cliente muda bairro ou modalidade
      return { code: c.code, description: c.description, type: c.type, value: c.value, maxDiscountCents: c.maxDiscountCents, minOrderCents: c.minOrderCents, discountCents: c.discountCents };
    });
  }

  // ------------------------------------------------------- pedido agendado

  /**
   * Horário possível para agendar: dá tempo de preparar (a partir de agora) e a loja
   * está aberta tanto quando a cozinha começa quanto na hora marcada.
   */
  private slotOk(
    store: StoreTimes & { timezone: string },
    h: Awaited<ReturnType<CatalogService['hours']>>,
    type: OrderType,
    at: Date,
    now = Date.now(),
  ) {
    const { ready, done } = leadTimes(store, type);
    const t = at.getTime();
    // 5 min de folga: o cliente escolheu o horário e demorou um pouco para enviar
    if (Number.isNaN(t) || t < now + (done - 5) * 60_000 || t > now + MAX_DAYS * DAY_MS) return false;
    const open = (ms: number) => isOpenAt(new Date(ms), store.timezone, h.shifts, h.special);
    return open(t - 60_000) && open(t - ready * 60_000);
  }

  /** Dias e horários que o cliente pode escolher (vazio se a loja não aceita agendamento). */
  async getSlots(key: string, storeSlug: string, type: OrderType) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const store = await this.findStore(trx, storeSlug);
      if (!store.acceptsScheduled) return { days: [] };
      const h = await this.hours(trx, [store.id]);
      const tz = store.timezone;
      const now = Date.now();
      const step = SLOT_MIN * 60_000;
      const today = localParts(new Date(now), tz).date;
      const tomorrow = localParts(new Date(now + DAY_MS), tz).date;
      const weekday = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, weekday: 'short', day: '2-digit', month: '2-digit' });
      const days = new Map<string, { date: string; label: string; times: { at: string; label: string }[] }>();
      for (let t = Math.ceil((now + leadTimes(store, type).done * 60_000) / step) * step; t <= now + MAX_DAYS * DAY_MS; t += step) {
        const at = new Date(t);
        if (!this.slotOk(store, h, type, at, now)) continue;
        const { date, minutes } = localParts(at, tz);
        let day = days.get(date);
        if (!day) {
          day = { date, label: date === today ? 'Hoje' : date === tomorrow ? 'Amanhã' : weekday.format(at), times: [] };
          days.set(date, day);
        }
        day.times.push({ at: at.toISOString(), label: `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}` });
      }
      return { days: [...days.values()] };
    });
  }

  // ---------------------------------------------------------------- pedido

  /**
   * Pedido do cardápio. O totem usa o mesmo caminho (channel 'totem'): telefone opcional e
   * pagamento no caixa (sem forma de pagamento: fica a receber). O atendente de IA também (channel 'whatsapp').
   */
  async placeOrder(key: string, storeSlug: string, dto: OrderInput, opts: PlaceOrderOptions = {}): Promise<PlacedOrder> {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const before = await opts.existing?.(trx);
      if (before) return before;
      const order = await this.saveOrder(trx, tenant.id, await this.checkOrder(trx, tenant.id, storeSlug, dto), dto, opts);
      await opts.created?.(trx, order);
      return order;
    });
  }

  /** Confere o pedido inteiro e devolve os valores, sem gravar nada (nem o cliente). */
  async simulateOrder(key: string, storeSlug: string, dto: OrderInput) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const c = await this.checkOrder(trx, tenant.id, storeSlug, dto);
      return {
        subtotalCents: c.cart.subtotalCents,
        deliveryFeeCents: c.deliveryFeeCents,
        discountCents: c.discountCents,
        totalCents: c.totalCents,
        estimatedMinutes: c.scheduledFor ? null : leadTimes(c.store, dto.type).done + (dto.type === 'delivery' ? c.extraTimeMin : 0),
        items: c.cart.items.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          soldByWeight: i.soldByWeight,
          totalCents: i.totalCents,
          options: i.options.map((o) => ({ groupName: o.groupName, name: o.name, quantity: o.quantity, unitPriceCents: o.unitPriceCents })),
        })),
      };
    });
  }

  /** Loja aberta, itens, bairro, mínimo, desconto e total: tudo o que pode recusar um pedido, antes de gravar. */
  private async checkOrder(trx: Trx, tenantId: string, storeSlug: string, dto: OrderInput) {
    const store = await this.findStore(trx, storeSlug);
    const h = await this.hours(trx, [store.id]);

    // 1. loja aberta (ou horário agendado válido) e modalidade aceita
    const scheduledFor = dto.scheduledFor ? new Date(dto.scheduledFor) : null;
    if (scheduledFor) {
      if (!store.acceptsScheduled) throw refuse('HORARIO_INDISPONIVEL', 'Esta loja não aceita pedidos agendados');
      if (!this.slotOk(store, h, dto.type, scheduledFor)) throw refuse('HORARIO_INDISPONIVEL', 'Este horário não está mais disponível. Escolha outro.');
    } else if (!this.isOpen(store, h)) {
      throw refuse('LOJA_FECHADA', store.acceptsScheduled ? 'A loja está fechada agora: escolha um horário para agendar' : 'A loja está fechada no momento');
    }
    const accepts = { delivery: store.acceptsDelivery, pickup: store.acceptsPickup, dine_in: store.acceptsDineIn }[dto.type];
    if (!accepts) throw refuse('MODALIDADE_NAO_ACEITA', 'A loja não aceita esta modalidade de pedido');

    // 2. carrinho: preços e regras de complementos calculados aqui
    // agendado: vale o dia marcado (um minuto antes, para o horário exato de fechar ainda ser daquele turno)
    const saleDay = saleWeekdayAt(scheduledFor ? new Date(scheduledFor.getTime() - 60_000) : new Date(), store.timezone, h.shifts);
    const pricingData = await loadPricingData(trx, store.id, dto.items, saleDay);
    let cart: ReturnType<typeof priceCart>;
    try {
      cart = priceCart(dto.items, pricingData);
    } catch (e) {
      if (e instanceof CartError)
        throw new UnprocessableEntityException({
          code: e.soldOut ? 'PRODUTO_EM_FALTA' : 'ITEM_INVALIDO',
          message: `${e.message}${e.offDay && store.acceptsScheduled ? '. Agende o pedido para um desses dias ou tire o item da sacola.' : ''}`,
          itemIndex: e.itemIndex,
        });
      throw e;
    }

    // 3. entrega: bairro, taxa e pedido mínimo
    let deliveryFeeCents = 0;
    let minOrderCents = store.minOrderCents;
    let extraTimeMin = 0;
    let neighborhood: { id: string; name: string; city: string } | null = null;
    if (dto.type === 'delivery') {
      if (!dto.address) throw new BadRequestException('Informe o endereço de entrega');
      const n = await trx
        .selectFrom('deliveryNeighborhoods')
        .select(['id', 'name', 'city', 'feeCents', 'minOrderCents', 'extraTimeMin'])
        .where('id', '=', dto.address.neighborhoodId)
        .where('storeId', '=', store.id)
        .where('isActive', '=', true)
        .executeTakeFirst();
      if (!n) throw refuse('BAIRRO_NAO_ATENDIDO', 'A loja não entrega neste bairro');
      neighborhood = n;
      deliveryFeeCents = n.feeCents;
      minOrderCents = n.minOrderCents ?? store.minOrderCents;
      extraTimeMin = n.extraTimeMin;
    }
    if (cart.subtotalCents < minOrderCents) {
      throw refuse('PEDIDO_MINIMO', `O pedido mínimo é de R$ ${(minOrderCents / 100).toFixed(2).replace('.', ',')}`);
    }

    // cupom: regras conferidas aqui, com o cupom travado até o pedido ser gravado (limite de usos)
    const phone = onlyDigits(dto.customer.phone ?? '');
    if (dto.useLoyaltyReward && dto.couponCode?.trim()) {
      throw new BadRequestException('Use o cupom ou o prêmio do cartão fidelidade: os dois juntos não dá');
    }
    // prêmio do cartão fidelidade: um pedido por vez para o mesmo telefone (não usa o mesmo prêmio duas vezes)
    let loyaltyCents = 0;
    if (dto.useLoyaltyReward) {
      const program = await activeProgram(trx);
      if (!program) throw new UnprocessableEntityException('O cartão fidelidade não está mais ativo');
      await sql`SELECT pg_advisory_xact_lock(hashtext(${`loyalty:${tenantId}:${phone}`}))`.execute(trx);
      const status = await loyaltyStatus(trx, program, phone);
      if (!status.available) throw new UnprocessableEntityException('Este telefone ainda não tem prêmio do cartão fidelidade');
      loyaltyCents = Math.min(program.rewardCents, cart.subtotalCents);
    }
    const coupon = dto.couponCode?.trim()
      ? await evaluateCoupon(trx, {
          storeId: store.id,
          code: dto.couponCode,
          subtotalCents: cart.subtotalCents,
          deliveryFeeCents,
          orderType: dto.type,
          phone: phone || null,
          lock: true,
        })
      : null;
    if (dto.pointsRewardId && (dto.couponCode?.trim() || loyaltyCents)) throw new BadRequestException('Use o cupom ou os pontos: os dois juntos não dá');
    const reward = dto.pointsRewardId
      ? await applyReward(trx, {
          rewardId: dto.pointsRewardId,
          storeId: store.id,
          tenantId,
          phone: phone || null,
          items: cart.items,
          pricing: pricingData,
          subtotalCents: cart.subtotalCents,
          deliveryFeeCents,
          orderType: dto.type,
        })
      : null;
    // o produto que sai de graça não ajuda a chegar no mínimo
    if (reward?.kind === 'product' && cart.subtotalCents - reward.discountCents < minOrderCents) {
      throw refuse('PEDIDO_MINIMO', `O pedido mínimo é de R$ ${(minOrderCents / 100).toFixed(2).replace('.', ',')}, sem contar o prêmio`);
    }
    const discountCents = reward?.discountCents ?? coupon?.discountCents ?? loyaltyCents;

    const totalCents = cart.subtotalCents + deliveryFeeCents - discountCents;
    if (dto.expectedTotalCents !== undefined && dto.expectedTotalCents !== totalCents) {
      throw new ConflictException({ code: 'TOTAL_MUDOU', message: 'Os preços mudaram. Revise o carrinho.', totalCents });
    }
    // o totem manda sem forma: quem recebe é o caixa
    if (dto.paymentMethod && !store.paymentMethods.includes(dto.paymentMethod)) {
      throw refuse('PAGAMENTO_NAO_ACEITO', `A loja não aceita esta forma de pagamento. Aceita ${paymentsText(store)}.`);
    }
    if (dto.paymentMethod === 'voucher' && store.voucherBrands.length && !store.voucherBrands.includes(dto.paymentBrand ?? '')) {
      throw refuse('BANDEIRA_DO_VALE', `${dto.paymentBrand ? 'A loja não aceita esta bandeira de vale' : 'Falta a bandeira do vale'}. Aceita ${store.voucherBrands.join(', ')}.`);
    }
    if (dto.paymentMethod === 'cash' && dto.changeForCents !== undefined && dto.changeForCents < totalCents) {
      throw new BadRequestException('O troco deve ser para um valor maior que o total');
    }
    return { store, cart, neighborhood, phone, coupon, reward, loyaltyCents, deliveryFeeCents, discountCents, totalCents, extraTimeMin, scheduledFor };
  }

  private async saveOrder(trx: Trx, tenantId: string, checked: Awaited<ReturnType<CatalogService['checkOrder']>>, dto: OrderInput, opts: PlaceOrderOptions): Promise<PlacedOrder> {
    const channel = opts.channel ?? 'catalog';
    const { store, cart, neighborhood, phone, coupon, reward, loyaltyCents, deliveryFeeCents, discountCents, totalCents, extraTimeMin, scheduledFor } = checked;

    // 4. cliente (um cadastro por telefone em cada tenant; no totem o telefone é opcional)
    const customerId = phone ? await saveCustomer(trx, tenantId, dto.customer.name.trim(), phone) : null;

    // 5. pedido
    // agendado: a previsão é o horário escolhido (pronto um pouco antes, na entrega)
    const now = scheduledFor ? scheduledFor.getTime() : Date.now();
    const minutes = (m: number) => new Date(now + m * 60_000);
    const lead = leadTimes(store, dto.type);
    const readyIn = scheduledFor ? -(lead.done - lead.ready) : lead.ready;
    const doneIn = scheduledFor ? 0 : lead.done + (dto.type === 'delivery' ? extraTimeMin : 0);
    const { n: number } = await sql<{ n: number }>`SELECT next_order_number(${store.id}) AS n`
      .execute(trx)
      .then((r) => r.rows[0]);
    // loja que dispensa o aceite: o pedido já entra em preparo (o agendado espera o atendente)
    const { autoPrepareCatalog } = await trx.selectFrom('stores').select('autoPrepareCatalog').where('id', '=', store.id).executeTakeFirstOrThrow();
    const prepareNow = autoPrepareCatalog && !scheduledFor;

    const order = await trx
      .insertInto('orders')
      .values({
        tenantId,
        storeId: store.id,
        number,
        channel,
        source: channel === 'catalog' ? (dto.source ?? null) : (opts.source ?? null),
        ...(prepareNow ? { status: 'preparing' as const, preparingAt: new Date() } : {}),
        type: dto.type,
        customerId,
        customerName: dto.customer.name.trim(),
        customerPhone: phone || null,
        deliveryAddress:
          dto.type === 'delivery' && dto.address && neighborhood
            ? {
                zipCode: dto.address.zipCode ?? null,
                street: dto.address.street.trim(),
                number: houseNumber(dto.address.number),
                complement: dto.address.complement?.trim() || null,
                reference: dto.address.reference?.trim() || null,
                neighborhood: neighborhood.name,
                city: neighborhood.city,
                state: store.state,
              }
            : null,
        neighborhoodId: neighborhood?.id ?? null,
        // mesa é opcional: o cliente pode não saber o número (a equipe localiza pelo nome)
        tableLabel: dto.type === 'dine_in' ? dto.tableLabel?.trim() || null : null,
        subtotalCents: cart.subtotalCents,
        deliveryFeeCents,
        discountCents,
        couponId: coupon?.id ?? null,
        couponCode: coupon?.code ?? null,
        totalCents,
        paymentMethod: dto.paymentMethod ?? null,
        paymentBrand: dto.paymentMethod === 'voucher' ? (dto.paymentBrand ?? null) : null,
        changeForCents: dto.paymentMethod === 'cash' ? (dto.changeForCents ?? null) : null,
        notes: dto.notes?.trim() || null,
        estimatedReadyAt: minutes(readyIn),
        estimatedDeliveryAt: minutes(doneIn),
        scheduledFor,
        loyaltyReward: loyaltyCents > 0 && !coupon,
        ...(reward ? { pointsUsed: reward.points, pointsReward: reward.label, pointsRewardKind: reward.kind } : {}),
      })
      .returning(['id', 'number'])
      .executeTakeFirstOrThrow();

    await insertOrderItems(trx, tenantId, order.id, cart.items);

    // "Estou no endereço de entrega": o GPS do cliente vira o ponto da rota (mais preciso que localizar o endereço).
    // Ignorado se impreciso ou longe da loja (ex.: pediu de outro lugar para entregar em casa).
    const a = dto.type === 'delivery' ? dto.address : undefined;
    if (a?.latitude != null && a.longitude != null && (a.accuracyM == null || a.accuracyM <= 500)) {
      await sql`
        UPDATE orders o
           SET delivery_location = ST_SetSRID(ST_MakePoint(${a.longitude}, ${a.latitude}), 4326)::geography,
               delivery_location_source = 'gps'
          FROM stores s
         WHERE o.id = ${order.id}
           AND s.id = o.store_id
           AND ST_DWithin(s.location, ST_SetSRID(ST_MakePoint(${a.longitude}, ${a.latitude}), 4326)::geography, 60000)`.execute(trx);
    }

    return { id: order.id, number: order.number, totalCents };
  }

  /** Acompanhamento público do pedido (o id é um UUID aleatório, difícil de adivinhar). */
  async getOrder(key: string, orderId: string) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const order = await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .select([
          'o.id',
          'o.number',
          'o.status',
          'o.type',
          'o.customerName',
          'o.deliveryAddress',
          'o.tableLabel',
          'o.subtotalCents',
          'o.deliveryFeeCents',
          'o.discountCents',
          'o.serviceFeeCents',
          'o.extraFeeCents',
          'o.couponCode',
          'o.totalCents',
          'o.isPaid',
          'o.paymentParts',
          'o.people',
          'o.channel',
          'o.paymentMethod',
          'o.paymentBrand',
          'o.changeForCents',
          'o.notes',
          'o.cancelReason',
          'o.placedAt',
          'o.preparingAt',
          'o.dispatchedAt',
          'o.completedAt',
          'o.cancelledAt',
          'o.estimatedDeliveryAt',
          'o.scheduledFor',
          'o.loyaltyReward',
          'o.pointsUsed',
          'o.pointsReward',
          'o.customerId',
          'o.customerPhone',
          's.name as storeName',
          's.slug as storeSlug',
          's.phone as storePhone',
        ])
        .where('o.id', '=', orderId)
        // conta de mesa aberta pela equipe: o cliente acompanha pelo QR da comanda impressa
        .where((eb) => eb.or([eb('o.channel', 'in', ['catalog', 'totem']), eb.and([eb('o.type', '=', 'dine_in'), eb('o.channel', '=', 'counter')])]))
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');

      const items = await trx
        .selectFrom('orderItems')
        .select(['id', 'name', 'quantity', 'soldByWeight', 'unitPriceCents', 'totalCents', 'notes'])
        .where('orderId', '=', orderId)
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
      // em entrega: saiu? quantas paradas antes desta? (o cliente vê "a caminho de você" quando é a próxima)
      let route: { started: boolean; departedAt: Date | null; stopsBefore: number; next: boolean; courierFirstName: string | null } | null = null;
      if (order.type === 'delivery' && order.status === 'dispatch') {
        const r = await trx
          .selectFrom('deliveryOrders as mine')
          .innerJoin('deliveries as d', 'd.id', 'mine.deliveryId')
          .leftJoin('couriers as c', 'c.id', 'd.courierId')
          .select([
            routeStarted('d').as('started'),
            routeDepartedAt('d').as('departedAt'),
            'c.name as courierName',
            sql<number>`(SELECT count(*)::int FROM delivery_orders x
                         WHERE x.delivery_id = d.id AND x.delivered_at IS NULL AND x.stop_sequence < mine.stop_sequence)`.as('stopsBefore'),
          ])
          .where('mine.orderId', '=', orderId)
          .where('d.status', 'in', ['assigned', 'on_route'])
          .executeTakeFirst();
        if (r) {
          route = {
            started: r.started,
            departedAt: r.departedAt,
            stopsBefore: r.stopsBefore,
            next: r.started && r.stopsBefore === 0,
            courierFirstName: r.courierName?.split(' ')[0] ?? null,
          };
        }
      }
      // avaliação (pedido concluído) e selos do cartão fidelidade deste telefone
      const { customerPhone, customerId, channel, isPaid, paymentParts, ...publicOrder } = order;
      /** conta da mesa: quem lê o papel pode não ser a pessoa do cadastro, e a observação é da equipe */
      const tableBill = channel === 'counter';
      const [review, program] = await Promise.all([
        trx.selectFrom('orderReviews').select(['rating', 'comment']).where('orderId', '=', orderId).executeTakeFirst(),
        activeProgram(trx),
      ]);
      const loyalty = program && customerPhone && !tableBill ? await loyaltyStatus(trx, program, customerPhone) : null;
      return {
        ...publicOrder,
        ...(tableBill ? { tableBill, notes: null, isPaid, receivedCents: isPaid ? order.totalCents : ((paymentParts ?? []) as { cents: number }[]).reduce((n, p) => n + p.cents, 0) } : {}),
        points: customerId && !tableBill ? await this.orderPoints(trx, orderId, customerId) : null,
        review: review ?? null,
        canReview: !review && this.canReview(order),
        loyalty,
        route,
        items: items.map(({ id, ...i }) => ({ ...i, options: options.filter((o) => o.orderItemId === id).map(({ orderItemId: _o, ...o }) => o) })),
      };
    });
  }

  /** Pontos que este pedido rendeu e o saldo do cliente (null = a marca não usa pontos). */
  private async orderPoints(trx: Trx, orderId: string, customerId: string) {
    if (!(await activePoints(trx))) return null;
    const [balance, mine] = await Promise.all([
      pointsBalance(trx, customerId),
      trx
        .selectFrom('pointsEntries')
        .select(sql<number>`coalesce(sum(points), 0)::int`.as('n'))
        .where('orderId', '=', orderId)
        .where('kind', 'in', ['earn', 'welcome'])
        .executeTakeFirstOrThrow(),
    ]);
    return { balance, earned: mine.n };
  }

  // ------------------------------------------------------------- avaliação

  /** Dá para avaliar até 7 dias depois de concluído. */
  private canReview(o: { status: string; completedAt: Date | null }) {
    return o.status === 'completed' && !!o.completedAt && Date.now() - new Date(o.completedAt).getTime() < 7 * DAY_MS;
  }

  /** O pedido na página de avaliação: vale para qualquer origem, então sai só o mínimo (sem nome, endereço nem valores). */
  async getReviewable(key: string, orderId: string) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const order = await trx
        .selectFrom('orders as o')
        .innerJoin('stores as s', 's.id', 'o.storeId')
        .select(['o.id', 'o.number', 'o.status', 'o.placedAt', 'o.completedAt', 's.name as storeName', 's.slug as storeSlug'])
        .where('o.id', '=', orderId)
        .where('o.channel', 'not in', REVIEWED_ELSEWHERE)
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      const [items, review] = await Promise.all([
        trx.selectFrom('orderItems').select(['name', 'quantity', 'soldByWeight']).where('orderId', '=', orderId).execute(),
        trx.selectFrom('orderReviews').select(['rating', 'comment']).where('orderId', '=', orderId).executeTakeFirst(),
      ]);
      const { completedAt: _c, ...rest } = order;
      return { ...rest, items, review: review ?? null, canReview: !review && this.canReview(order) };
    });
  }

  /** Estrelas e comentário do cliente (uma vez por pedido; só a loja vê). */
  async reviewOrder(key: string, orderId: string, dto: ReviewDto) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const order = await trx
        .selectFrom('orders')
        .select(['storeId', 'status', 'completedAt'])
        .where('id', '=', orderId)
        .where('channel', 'not in', REVIEWED_ELSEWHERE)
        .executeTakeFirst();
      if (!order) throw new NotFoundException('Pedido não encontrado');
      if (!this.canReview(order)) throw new UnprocessableEntityException('Este pedido não pode mais ser avaliado');
      const saved = await trx
        .insertInto('orderReviews')
        .values({ orderId, tenantId: tenant.id, storeId: order.storeId, rating: dto.rating, comment: dto.comment?.trim() || null })
        .onConflict((oc) => oc.column('orderId').doNothing())
        .returning(['rating', 'comment'])
        .executeTakeFirst();
      if (!saved) throw new ConflictException('Este pedido já foi avaliado');
      return saved;
    });
  }

  // ------------------------------------------------------ cartão fidelidade

  /**
   * Primeiro passo da finalização: o cliente digita o celular e já volta com o nome,
   * o bairro do último pedido de entrega nesta loja e os selos do cartão fidelidade.
   * Rua e número não voltam: quem souber só o telefone de alguém não descobre o endereço.
   */
  async lookupCustomer(key: string, storeSlug: string, phone: string) {
    const tenant = await this.resolveTenant(key);
    return this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const digits = onlyDigits(phone);
      const store = await this.findStore(trx, storeSlug);
      const [customer, last, program, points] = await Promise.all([
        customerByPhone(trx, tenant.id, digits),
        trx
          .selectFrom('orders')
          .select('neighborhoodId')
          .where('customerPhone', '=', digits)
          .where('storeId', '=', store.id)
          .where('type', '=', 'delivery')
          .where('neighborhoodId', 'is not', null)
          .orderBy('placedAt', 'desc')
          .limit(1)
          .executeTakeFirst(),
        activeProgram(trx),
        activePoints(trx),
      ]);
      return {
        /** null = a marca não usa pontos */
        pointsBalance: points ? (customer ? await pointsBalance(trx, customer.id) : 0) : null,
        name: customer?.name ?? null,
        neighborhoodId: last?.neighborhoodId ?? null,
        loyalty: program && digits.length >= 10 ? await loyaltyStatus(trx, program, digits) : null,
      };
    });
  }

  // -------------------------------------------------------------- internos

  private async findStore(trx: Trx, slug: string) {
    const store = await trx
      .selectFrom('stores')
      .select(PUBLIC_STORE_COLUMNS)
      .where('slug', '=', slug)
      .where('isActive', '=', true)
      .executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');
    return store;
  }
}
