/**
 * Cliente da plataforma aberta da 99Food (https://openapi.99food.com).
 * Aplicativo centralizado da plataforma: NINETY_NINE_APP_ID e NINETY_NINE_APP_SECRET.
 * Cada loja tem o seu auth_token, pedido pelo app_shop_id (o código da loja no nosso aplicativo).
 *
 * Ids da 99 (app, loja, pedido) são inteiros de 64 bits: o JSON é lido com json-bigint e os ids
 * ficam como texto aqui dentro. Valores em centavos.
 */
import { createHash } from 'node:crypto';
import JSONbig from 'json-bigint';

const BASE = process.env.NINETY_NINE_API_URL ?? 'https://openapi.99food.com';
const TIMEOUT_MS = 12_000;

/** Lê JSON da 99 sem perder os ids grandes (viram texto). */
export const parseBig = JSONbig({ storeAsString: true, useNativeBigInt: false }).parse as (text: string) => any;

export class NinetyNineError extends Error {
  constructor(
    readonly errno: number,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

/** errno de token vencido ou inexistente: pede outro e tenta de novo */
export const TOKEN_EXPIRED = 10102;
export const TOKEN_MISSING = 10101;

export function ninetyNineConfigured() {
  return !!process.env.NINETY_NINE_APP_ID && !!process.env.NINETY_NINE_APP_SECRET;
}

const appId = () => process.env.NINETY_NINE_APP_ID ?? '';
const appSecret = () => process.env.NINETY_NINE_APP_SECRET ?? '';

/** Confere a assinatura do webhook: MD5(corpo cru + segredo do app). */
export function validWebhookSign(raw: Buffer | string, header: string | undefined) {
  if (!header || !appSecret()) return false;
  const sign = createHash('md5').update(Buffer.concat([Buffer.isBuffer(raw) ? raw : Buffer.from(raw), Buffer.from(appSecret())])).digest('hex');
  return sign.toLowerCase() === header.trim().toLowerCase();
}

/** Assinatura das chamadas com app_id (parâmetros em ordem alfabética, "k=v" unidos por &, + segredo). */
function signParams(params: Record<string, string | number>) {
  const str = Object.keys(params)
    .filter((k) => params[k] !== '' && params[k] !== undefined && params[k] !== null)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return createHash('md5').update(str + appSecret()).digest('hex');
}

/** Corpo JSON com ids grandes sem aspas (a 99 espera número): marca e tira as aspas depois. */
function bodyWithBigIds(body: Record<string, unknown>, bigKeys: string[]) {
  let json = JSON.stringify(body);
  for (const k of bigKeys) json = json.replace(new RegExp(`"${k}":"(\\d+)"`, 'g'), `"${k}":$1`);
  return json;
}

async function call<T>(method: 'GET' | 'POST', path: string, params: Record<string, unknown>, bigKeys: string[] = []): Promise<T> {
  const url = new URL(path, BASE);
  const init: RequestInit = { method, signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (method === 'GET') {
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  } else {
    init.headers = { 'content-type': 'application/json' };
    init.body = bodyWithBigIds(params, bigKeys);
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw new NinetyNineError(-1, `Sem resposta da 99Food (${(e as Error).message})`);
  }
  const text = await res.text();
  let data: { errno?: number; errmsg?: string; requestId?: string; traceId?: string; data?: T };
  try {
    data = parseBig(text);
  } catch {
    throw new NinetyNineError(-1, `Resposta inválida da 99Food (HTTP ${res.status})`);
  }
  const requestId = data.requestId ?? data.traceId;
  if (!res.ok) throw new NinetyNineError(-1, `99Food respondeu HTTP ${res.status}${data.errmsg ? `: ${data.errmsg}` : ''}`, requestId);
  const errno = Number(data.errno ?? 0);
  if (errno !== 0) throw new NinetyNineError(errno, `${data.errmsg ?? 'Erro da 99Food'} (código ${errno}${requestId ? `, pedido ${requestId}` : ''})`, requestId);
  return data.data as T;
}

// ------------------------------------------------------------------ tipos (só o que usamos)

export interface NnSubItem {
  app_item_id?: string;
  app_external_id?: string;
  name?: string;
  sku_price?: number;
  total_price?: number;
  amount?: number;
  sub_item_list?: NnSubItem[];
}

export interface NnItem extends NnSubItem {
  remark?: string;
  real_price?: number;
  sales_type?: string;
  weight?: string | number;
  weight_unit?: string;
  promotion_detail?: { promo_type?: number; promo_discount?: number; shop_subside_price?: number } | null;
}

export interface NnOrder {
  order_id: string;
  status?: number;
  order_index?: number;
  remark?: string;
  pay_type?: number;
  pay_method?: number;
  pay_channel?: number;
  change_for?: number;
  delivery_type?: number;
  fulfillment_mode?: number;
  expected_cook_eta?: number;
  expected_arrived_eta?: number;
  create_time?: number;
  need_cutlery?: boolean;
  handover_code?: string;
  takeaway_code?: string;
  pickup_code?: string;
  price?: {
    order_price?: number;
    items_discount?: number;
    delivery_discount?: number;
    delivery_price?: number;
    store_charged_delivery_price?: number;
    real_price?: number;
    real_pay_price?: number;
    shop_paid_money?: number;
    customer_need_paying_money?: number;
    meal_top_up_price?: number;
    service_price?: number;
    others_fees?: { small_order_price?: number; total_tip_money?: number; service_price?: number; coupon_discount?: number; meal_top_up_price?: number };
  };
  shop?: { shop_id?: string; app_shop_id?: string; shop_name?: string };
  receive_address?: {
    name?: string;
    first_name?: string;
    last_name?: string;
    phone?: string;
    calling_code?: string;
    poi_address?: string;
    poi_display_name?: string;
    house_number?: string;
    state?: string;
    city?: string;
    district?: string;
    street_name?: string;
    street_number?: string;
    formatted_address?: string;
    postal_code?: string;
    postalCode?: string;
    complement?: string;
    reference?: string;
    poi_lat?: number;
    poi_lng?: number;
    virtual_phone_number?: string;
    locator?: string;
  } | null;
  order_items?: NnItem[];
  promotions?: { promo_type?: number; promo_discount?: number; shop_subside_price?: number }[];
}

/** Cardápio da loja na 99 (GET /v3/item/item/list). Preços em centavos. */
export interface NnMenu {
  menus?: { app_menu_id: string; menu_name: string; app_category_ids?: string[] }[];
  categories?: { app_category_id: string; category_name: string; app_item_ids?: string[]; priority?: number }[];
  items?: {
    app_item_id: string;
    item_name: string;
    short_desc?: string | null;
    head_img?: string | null;
    price?: number;
    activity_price?: number;
    priority?: number;
    /** 1 disponível, 2 indisponível */
    status?: number;
    is_sold_separately?: boolean;
    app_modifier_group_ids?: string[];
    app_external_id?: string;
  }[];
  modifier_groups?: {
    app_modifier_group_id: string;
    modifier_group_name: string;
    /** 1 obrigatório, 2 opcional */
    is_required?: number;
    quantity_min_permitted?: number;
    quantity_max_permitted?: number;
    buy_mode?: number;
    app_mg_items?: { app_item_id: string; price?: number }[];
  }[];
}

/** Entregador da loja, para o aviso de saída para entrega. */
export interface NnCourier {
  name: string;
  /** só os números, com DDD e sem o 55 */
  phone: string;
  vehicle?: 'bicycle' | 'car' | 'motorcycle' | 'on_foot' | null;
  plate?: string | null;
  pickupAt: Date;
  deliveryAt: Date;
}

const VEHICLE = { on_foot: 100, motorcycle: 102, bicycle: 103, car: 104 } as const;

export interface NnShop {
  shop_id?: string;
  app_shop_id?: string;
  name?: string;
  biz_status?: number;
  sub_biz_status?: number;
}

/** Motivos de cancelamento da 99 (reason_id). */
export const CANCEL_REASONS = {
  soldOut: 1010,
  closed: 1020,
  busy: 1030,
  accident: 1040,
  customer: 1050,
  noCourier: 1060,
  menu: 1070,
  outsideArea: 1071,
  unsafe: 1072,
  fraud: 1073,
  fees: 1074,
  other: 1080,
} as const;

/** Escolhe o motivo da 99 pelo texto do cancelamento daqui. */
export function pickCancelReason(text: string | null | undefined, selfDelivery: boolean) {
  const t = (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const has = (...w: string[]) => w.some((x) => t.includes(x));
  if (has('esgot', 'acabou', 'falta', 'sem estoque', 'indispon')) return CANCEL_REASONS.soldOut;
  if (has('fechad', 'encerr')) return CANCEL_REASONS.closed;
  if (has('movimento', 'ocupad', 'demora', 'muitos pedidos', 'cheio')) return CANCEL_REASONS.busy;
  if (has('luz', 'energia', 'queda', 'acidente', 'equipamento', 'gas')) return CANCEL_REASONS.accident;
  if (selfDelivery && has('entregador', 'motoboy')) return CANCEL_REASONS.noCourier;
  if (selfDelivery && has('area', 'distan', 'longe', 'nao entreg')) return CANCEL_REASONS.outsideArea;
  if (has('trote', 'fraude', 'golpe')) return CANCEL_REASONS.fraud;
  if (has('cardapio', 'preco errado')) return CANCEL_REASONS.menu;
  if (has('cliente', 'desist', 'pediu para cancelar')) return CANCEL_REASONS.customer;
  return CANCEL_REASONS.other;
}

// ------------------------------------------------------------------ chamadas

export const NinetyNineClient = {
  /** auth_token da loja (a 99 limita a 1 pedido a cada 30 s por loja). */
  getToken(appShopId: string) {
    return call<{ auth_token: string; token_expiration_time: number }>('GET', '/v1/auth/authtoken/get', {
      app_id: appId(),
      app_secret: appSecret(),
      app_shop_id: appShopId,
    });
  },

  refreshToken(appShopId: string) {
    return call<boolean>('GET', '/v1/auth/authtoken/refresh', { app_id: appId(), app_secret: appSecret(), app_shop_id: appShopId });
  },

  /** Lojas ligadas ao nosso aplicativo. */
  authorizedShops(pageNo = 1) {
    const params = { app_id: appId(), page_no: pageNo, page_size: 15, timestamp: Math.floor(Date.now() / 1000) };
    return call<{ total_cnt: number; shops: { shop_id: string; shop_name: string; app_shop_id?: string; bound_flag: number }[] }>(
      'POST',
      '/v3/auth/authorization/getAuthorizedShops',
      { ...params, sign: signParams(params) },
      ['app_id'],
    );
  },

  shopDetail(token: string) {
    return call<NnShop>('GET', '/v1/shop/shop/detail', { auth_token: token });
  },

  orderDetail(token: string, orderId: string) {
    return call<NnOrder>('GET', '/v1/order/order/detail', { auth_token: token, order_id: orderId });
  },

  confirm(token: string, orderId: string) {
    return call('POST', '/v1/order/order/confirm', { auth_token: token, order_id: orderId }, ['order_id']);
  },

  ready(token: string, orderId: string) {
    return call('POST', '/v1/order/order/ready', { auth_token: token, order_id: orderId }, ['order_id']);
  },

  /** Entrega da loja: entregue ao cliente. */
  delivered(token: string, orderId: string) {
    return call('POST', '/v1/order/order/delivered', { auth_token: token, order_id: orderId }, ['order_id']);
  },

  /** Entrega da loja: saiu para entrega, com o entregador (o cliente acompanha no app da 99). */
  selfDispatch(token: string, orderId: string, c: NnCourier) {
    const name = c.name.trim().replace(/\s+/g, ' ');
    const [first, ...rest] = name.split(' ');
    const vehicle = c.vehicle ? { vehicle_type: VEHICLE[c.vehicle], ...(c.plate ? { vehicle_number: c.plate } : {}) } : null;
    return call(
      'POST',
      '/v1/order/selfdelivery/dispatch',
      {
        auth_token: token,
        order_id: orderId,
        courier_info: { courier_name: name, courier_first_name: first, courier_last_name: rest.join(' ') || first, courier_phone_code: '+55', courier_phone: c.phone },
        ...(vehicle ? { vehicle } : {}),
        limit_time: { pickup_time: Math.floor(c.pickupAt.getTime() / 1000), delivery_time: Math.floor(c.deliveryAt.getTime() / 1000) },
      },
      ['order_id'],
    );
  },

  /** Cardápio da loja na 99. */
  menu(token: string) {
    return call<NnMenu>('GET', '/v3/item/item/list', { auth_token: token });
  },

  /** Retirada: o cliente buscou o pedido. */
  pickedUp(token: string, orderId: string) {
    return call('POST', '/v1/order/order/finish', { auth_token: token, order_id: orderId }, ['order_id']);
  },

  cancel(token: string, orderId: string, reasonId: number, reason: string | null) {
    return call('POST', '/v1/order/order/cancel', { auth_token: token, order_id: orderId, reason_id: reasonId, ...(reason ? { reason } : {}) }, ['order_id']);
  },

  /** Resposta ao pedido de cancelamento do cliente. */
  answerCancelApply(token: string, orderId: string, applyId: string, agree: boolean, reason?: string) {
    return call('POST', '/v1/order/apply/cancel', { auth_token: token, order_id: orderId, apply_id: applyId, agree, ...(reason ? { reason } : {}) }, ['order_id', 'apply_id']);
  },
};
