/**
 * Cliente da API de parceiros do iFood (https://merchant-api.ifood.com.br).
 * Aplicativo centralizado da plataforma: um único acesso (client_credentials) para todas as
 * lojas que autorizaram o app. Valores dos pedidos em reais.
 */

const BASE = 'https://merchant-api.ifood.com.br';
const TIMEOUT_MS = 15_000;

export class IfoodError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface IfoodEvent {
  id: string;
  code: string; // PLC, CFM, PRS, RTP, DSP, CON, CAN, CAR, CARF, HSD, DDCR...
  fullCode?: string;
  orderId: string;
  merchantId: string;
  createdAt?: string;
  salesChannel?: string;
  metadata?: Record<string, unknown>;
}

export interface IfoodOption {
  id?: string;
  name?: string;
  groupName?: string;
  externalCode?: string;
  quantity?: number;
  unitPrice?: number;
  price?: number;
  addition?: number;
  customizations?: IfoodOption[];
}

export interface IfoodOrder {
  id: string;
  displayId?: string;
  createdAt?: string;
  orderType?: 'DELIVERY' | 'TAKEOUT' | 'DINE_IN' | 'INDOOR' | string;
  orderTiming?: 'IMMEDIATE' | 'SCHEDULED' | string;
  isTest?: boolean;
  merchant?: { id: string; name?: string };
  schedule?: { deliveryDateTimeStart?: string; deliveryDateTimeEnd?: string };
  takeout?: { mode?: string; takeoutDateTime?: string };
  items?: {
    name: string;
    externalCode?: string;
    quantity: number;
    unitPrice?: number;
    optionsPrice?: number;
    totalPrice?: number;
    observations?: string;
    options?: IfoodOption[];
  }[];
  total?: { subTotal?: number; deliveryFee?: number; additionalFees?: number; benefits?: number; orderAmount?: number };
  benefits?: { value?: number; target?: string; sponsorshipValues?: { name?: string; value?: number }[] }[];
  additionalFees?: { type?: string; description?: string; value?: number; liabilities?: { name?: string; percentage?: number }[] }[];
  payments?: {
    prepaid?: number;
    pending?: number;
    methods?: { value?: number; method?: string; prepaid?: boolean; type?: string; card?: { brand?: string }; cash?: { changeFor?: number }; wallet?: { name?: string } }[];
  };
  customer?: {
    id?: string;
    name?: string;
    documentNumber?: string;
    phone?: { number?: string; localizer?: string; localizerExpiration?: string };
  };
  delivery?: {
    mode?: string;
    deliveredBy?: string;
    deliveryDateTime?: string;
    observations?: string;
    pickupCode?: string;
    deliveryAddress?: {
      streetName?: string;
      streetNumber?: string;
      formattedAddress?: string;
      neighborhood?: string;
      complement?: string;
      reference?: string;
      postalCode?: string;
      city?: string;
      state?: string;
      coordinates?: { latitude?: number; longitude?: number };
    };
  };
  extraInfo?: string;
}

/** Acesso da plataforma (vale ~6 h); renovado sozinho um pouco antes de vencer. */
let cached: { token: string; until: number } | null = null;
let pending: Promise<string> | null = null;

export function ifoodConfigured() {
  return Boolean(process.env.IFOOD_CLIENT_ID && process.env.IFOOD_CLIENT_SECRET);
}

async function accessToken(force = false): Promise<string> {
  if (!force && cached && cached.until > Date.now()) return cached.token;
  if (pending) return pending;
  pending = (async () => {
    const clientId = process.env.IFOOD_CLIENT_ID;
    const clientSecret = process.env.IFOOD_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new IfoodError(0, 'Integração com o iFood não configurada no servidor');
    const res = await fetch(`${BASE}/authentication/v1.0/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grantType: 'client_credentials', clientId, clientSecret }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((e: Error) => {
      throw new IfoodError(0, `Sem resposta do iFood (${e.name === 'TimeoutError' ? 'tempo esgotado' : e.message})`);
    });
    const body = (await res.json().catch(() => null)) as { accessToken?: string; expiresIn?: number } | null;
    if (!res.ok || !body?.accessToken) throw new IfoodError(res.status, `O iFood recusou o acesso da plataforma (${res.status})`);
    // renova 10 min antes de vencer
    cached = { token: body.accessToken, until: Date.now() + Math.max(60, (body.expiresIn ?? 21_600) - 600) * 1000 };
    return cached.token;
  })().finally(() => {
    pending = null;
  });
  return pending;
}

async function call<T>(method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}, retried = false): Promise<{ status: number; body: T | null }> {
  const token = await accessToken();
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}), ...opts.headers },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new IfoodError(0, `Sem resposta do iFood (${(e as Error).name === 'TimeoutError' ? 'tempo esgotado' : (e as Error).message})`);
  }
  // acesso venceu antes da hora: pega outro uma vez
  if (res.status === 401 && !retried) {
    await accessToken(true);
    return call<T>(method, path, opts, true);
  }
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const b = body as { message?: unknown; description?: unknown; error?: { message?: unknown } } | null;
    const msg = b?.description ?? b?.message ?? b?.error?.message;
    throw new IfoodError(res.status, `iFood respondeu ${res.status}${msg ? `: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}` : ''}`);
  }
  return { status: res.status, body: body as T };
}

export const IfoodClient = {
  /** Lojas que autorizaram o app da plataforma. */
  async merchants(): Promise<{ id: string; name?: string }[]> {
    const { body } = await call<{ id: string; name?: string }[]>('GET', '/merchant/v1.0/merchants');
    return Array.isArray(body) ? body : [];
  },

  async merchant(merchantId: string): Promise<{ id: string; name?: string }> {
    const { body } = await call<{ id: string; name?: string }>('GET', `/merchant/v1.0/merchants/${merchantId}`);
    if (!body?.id) throw new IfoodError(404, 'Loja não encontrada no iFood');
    return body;
  },

  /** Eventos pendentes das lojas informadas (até 100 por consulta; 204 = nenhum). */
  async poll(merchantIds: string[]): Promise<IfoodEvent[]> {
    const out: IfoodEvent[] = [];
    for (let i = 0; i < merchantIds.length; i += 100) {
      const { body } = await call<IfoodEvent[]>('GET', '/events/v1.0/events:polling', { headers: { 'x-polling-merchants': merchantIds.slice(i, i + 100).join(',') } });
      if (Array.isArray(body)) out.push(...body);
    }
    return out;
  },

  async acknowledge(ids: string[]) {
    for (let i = 0; i < ids.length; i += 1000) {
      await call('POST', '/events/v1.0/events/acknowledgment', { body: ids.slice(i, i + 1000).map((id) => ({ id })) });
    }
  },

  async getOrder(orderId: string): Promise<IfoodOrder> {
    const { body } = await call<IfoodOrder>('GET', `/order/v1.0/orders/${orderId}`);
    if (!body?.id) throw new IfoodError(404, 'Pedido não encontrado no iFood');
    return body;
  },

  confirm: (orderId: string) => call('POST', `/order/v1.0/orders/${orderId}/confirm`),
  startPreparation: (orderId: string) => call('POST', `/order/v1.0/orders/${orderId}/startPreparation`),
  dispatch: (orderId: string) => call('POST', `/order/v1.0/orders/${orderId}/dispatch`),
  readyToPickup: (orderId: string) => call('POST', `/order/v1.0/orders/${orderId}/readyToPickup`),

  async cancellationReasons(orderId: string): Promise<{ cancelCodeId: string; description: string }[]> {
    const { body } = await call<{ cancelCodeId: string; description: string }[]>('GET', `/order/v1.0/orders/${orderId}/cancellationReasons`);
    return Array.isArray(body) ? body : [];
  },

  requestCancellation: (orderId: string, cancellationCode: string, reason: string) =>
    call('POST', `/order/v1.0/orders/${orderId}/requestCancellation`, { body: { reason, cancellationCode } }),

  /** Cardápios da loja (o principal tem o contexto DEFAULT). */
  async catalogs(merchantId: string): Promise<{ catalogId: string; context?: string[]; status?: string }[]> {
    const { body } = await call<{ catalogId: string; context?: string[]; status?: string }[]>('GET', `/catalog/v2.0/merchants/${merchantId}/catalogs`);
    return Array.isArray(body) ? body : [];
  },

  /** Categorias com os itens, complementos e preços. */
  async categories(merchantId: string, catalogId: string): Promise<unknown[]> {
    const { body } = await call<unknown[]>('GET', `/catalog/v2.0/merchants/${merchantId}/catalogs/${catalogId}/categories?includeItems=true`);
    return Array.isArray(body) ? body : [];
  },

  /** Pedido de cancelamento do cliente (negociação): aceitar ou recusar. */
  acceptDispute: (disputeId: string) => call('POST', `/order/v1.0/disputes/${disputeId}/accept`, { body: {} }),
  rejectDispute: (disputeId: string, reason: string) => call('POST', `/order/v1.0/disputes/${disputeId}/reject`, { body: { reason } }),
};

/** Escolhe o motivo do iFood mais parecido com o motivo escrito aqui. */
export function pickCancelCode(reason: string | null, options: { cancelCodeId: string; description: string }[]) {
  const r = (reason ?? '').toLowerCase();
  const by = (re: RegExp) => options.find((o) => re.test(o.description.toLowerCase()));
  const rules: [RegExp, RegExp][] = [
    [/falta|indispon|acabou/, /indispon/],
    [/fora da [áa]rea|n[ãa]o entrega/, /fora da área/],
    [/duplicad|repetid/, /duplicado/],
    [/entregador|motoboy/, /entregador/],
    [/abr(e|ir)[áa]? mais tarde/, /mais tarde/],
    [/hor[áa]rio|fechad/, /horário/],
    [/bloquead|golpe|trote|fraude/, /golpe|trote/],
    [/risco|perigos/, /risco/],
    [/promo[çc]/, /promoção/],
    [/sistema|internet|impressora/, /sistema/],
  ];
  for (const [mine, theirs] of rules) if (mine.test(r)) {
    const hit = by(theirs);
    if (hit) return hit;
  }
  return by(/dificuldades internas/) ?? options[0];
}
