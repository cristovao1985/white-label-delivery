/**
 * Cliente da API de integração do Quero Delivery (https://api.quero.io/documentation/).
 * Autenticação: header `Authorization: Basic <token>` + `placeId` na query de toda rota.
 * O formato dos pedidos segue o padrão Open Delivery (valores em reais).
 */

export type QueroEnvironment = 'stage' | 'production';

const BASE: Record<QueroEnvironment, string> = {
  stage: 'https://stageapi.quero.io',
  production: 'https://api.quero.io',
};

const TIMEOUT_MS = 15_000;

export class QueroError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Evento devolvido pelo polling (a documentação mostra o resumo do pedido; o id do evento pode vir junto). */
export interface QueroEvent {
  id?: string;
  _id?: string;
  eventId?: string;
  orderId: string;
  orderCode?: string;
  status?: string;
  eventType?: string;
  typeOfPayment?: string;
  totalPrice?: number;
  createdAt?: string;
}

export interface QueroMoney {
  value: number;
  currency?: string;
}

export interface QueroOption {
  id?: string;
  name?: string;
  externalCode?: string;
  quantity?: number;
  unitPrice?: QueroMoney | number;
  totalPrice?: QueroMoney | number;
  specialInstructions?: string;
  // algumas integrações mandam o grupo junto
  groupName?: string;
  group?: { name?: string };
}

export interface QueroOrder {
  id: string;
  type?: 'DELIVERY' | 'TAKEOUT' | string;
  displayId?: string;
  createdAt?: string;
  orderTiming?: string;
  /** última etapa na Quero (vem na resposta, mas não está na documentação) */
  lastEvent?: string;
  items?: {
    id?: string;
    name: string;
    externalCode?: string;
    quantity: number;
    specialInstructions?: string;
    unitPrice?: QueroMoney;
    optionsPrice?: QueroMoney;
    totalPrice?: QueroMoney;
    options?: QueroOption[];
  }[];
  otherFees?: { name?: string; type?: string; receivedBy?: string; price?: QueroMoney; observation?: string }[];
  discounts?: { amount?: QueroMoney }[];
  total?: { itemsPrice?: QueroMoney; otherFees?: QueroMoney; discount?: QueroMoney; orderAmount?: QueroMoney };
  payments?: {
    prepaid?: number;
    pending?: number;
    methods?: { value?: number; type?: string; method?: string; methodInfo?: string; brand?: string; changeFor?: number }[];
  };
  customer?: { id?: string; name?: string; phone?: { number?: string; extension?: string }; documentNumber?: string };
  delivery?: {
    deliveredBy?: string;
    deliveryAddress?: {
      state?: string;
      city?: string;
      district?: string;
      street?: string;
      number?: string;
      complement?: string;
      reference?: string;
      formattedAddress?: string;
      postalCode?: string;
      coordinates?: { latitude?: number; longitude?: number };
    };
    estimatedDeliveryDateTime?: string;
  };
  extraInfo?: string;
}

export type QueroCancelCode =
  | 'SYSTEMIC_ISSUES'
  | 'DUPLICATE_APPLICATION'
  | 'UNAVAILABLE_ITEM'
  | 'RESTAURANT_WITHOUT_DELIVERY_MAN'
  | 'OUTDATED_MENU'
  | 'ORDER_OUTSIDE_THE_DELIVERY_AREA'
  | 'BLOCKED_CUSTOMER'
  | 'OUTSIDE_DELIVERY_HOURS'
  | 'INTERNAL_DIFFICULTIES_OF_THE_RESTAURANT'
  | 'RISK_AREA';

export class QueroClient {
  constructor(
    private readonly env: QueroEnvironment,
    private readonly placeId: string,
    private readonly token: string,
  ) {}

  private async call<T>(method: string, path: string, opts: { query?: Record<string, string>; body?: unknown } = {}): Promise<{ status: number; body: T | null }> {
    const url = new URL(BASE[this.env] + path);
    url.searchParams.set('placeId', this.placeId);
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: { authorization: `Basic ${this.token}`, ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      throw new QueroError(0, `Sem resposta da Quero (${(e as Error).name === 'TimeoutError' ? 'tempo esgotado' : (e as Error).message})`);
    }
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!res.ok) {
      const msg = (body as { message?: unknown } | null)?.message;
      throw new QueroError(res.status, `Quero respondeu ${res.status}${msg ? `: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}` : ''}`);
    }
    return { status: res.status, body: body as T };
  }

  /** Confere placeId e token (lista uma categoria). */
  async ping() {
    await this.call('GET', '/categoria', { query: { limit: '1' } });
  }

  /** Lista paginada (máx. 50 por página) até trazer tudo. */
  private async all(path: string, key: 'list' | 'produtos'): Promise<unknown[]> {
    const out: unknown[] = [];
    for (let offset = 0; offset < 5000; offset += 50) {
      const { body } = await this.call<{ data?: { totalCount?: number; list?: unknown[]; produtos?: unknown[] } }>('GET', path, { query: { limit: '50', offset: String(offset) } });
      const page = body?.data?.[key] ?? [];
      out.push(...page);
      if (page.length < 50 || out.length >= (body?.data?.totalCount ?? Infinity)) break;
    }
    return out;
  }

  /** Cardápio da loja: categorias e produtos (com as variações = complementos). */
  async menu() {
    return { categories: await this.all('/categoria', 'list'), products: await this.all('/produto', 'produtos') };
  }

  /** Eventos pendentes (204 = nenhum). */
  async poll(): Promise<QueroEvent[]> {
    const { body } = await this.call<unknown>('GET', '/orders/events:polling');
    if (!body) return [];
    if (Array.isArray(body)) return body as QueroEvent[];
    const data = (body as { data?: unknown }).data;
    return Array.isArray(data) ? (data as QueroEvent[]) : [];
  }

  async acknowledge(events: { id: string; orderId: string; eventType: string }[]) {
    if (events.length) await this.call('POST', '/orders/events/acknowledgment', { body: events });
  }

  async getOrder(orderId: string): Promise<QueroOrder> {
    const { body } = await this.call<QueroOrder | { data: QueroOrder }>('GET', '/orders', { query: { orderId } });
    const o = body && 'data' in body && body.data ? body.data : (body as QueroOrder);
    if (!o?.id) throw new QueroError(404, 'Pedido não encontrado na Quero');
    return o;
  }

  confirm(orderId: string) {
    return this.call('POST', `/orders/${orderId}/confirm`);
  }

  dispatch(orderId: string) {
    return this.call('POST', `/orders/${orderId}/dispatch`);
  }

  /** A documentação escreve "ready-fo-pickup": tenta a grafia certa e, se não existir, a da documentação. */
  async readyForPickup(orderId: string) {
    try {
      return await this.call('POST', `/orders/${orderId}/ready-for-pickup`);
    } catch (e) {
      if (e instanceof QueroError && e.status === 404) return this.call('POST', `/orders/${orderId}/ready-fo-pickup`);
      throw e;
    }
  }

  deliveryCompleted(orderId: string) {
    return this.call('POST', `/orders/${orderId}/delivery-completed`);
  }

  requestCancellation(orderId: string, code: QueroCancelCode, reason: string) {
    return this.call('POST', `/orders/${orderId}/request-cancellation`, { body: { code, reason, mode: 'MANUAL' } });
  }
}

/** Motivo de cancelamento daqui -> código da Quero. */
export function cancelCodeFor(reason: string | null): QueroCancelCode {
  const r = (reason ?? '').toLowerCase();
  if (/falta|indispon|acabou/.test(r)) return 'UNAVAILABLE_ITEM';
  if (/fora da [áa]rea|n[ãa]o entrega/.test(r)) return 'ORDER_OUTSIDE_THE_DELIVERY_AREA';
  if (/duplicad|repetid/.test(r)) return 'DUPLICATE_APPLICATION';
  if (/entregador|motoboy/.test(r)) return 'RESTAURANT_WITHOUT_DELIVERY_MAN';
  if (/hor[áa]rio|fechad/.test(r)) return 'OUTSIDE_DELIVERY_HOURS';
  if (/card[áa]pio|pre[çc]o/.test(r)) return 'OUTDATED_MENU';
  if (/bloquead|golpe|trote|fraude/.test(r)) return 'BLOCKED_CUSTOMER';
  if (/risco|perigos/.test(r)) return 'RISK_AREA';
  if (/sistema|internet|impressora/.test(r)) return 'SYSTEMIC_ISSUES';
  return 'INTERNAL_DIFFICULTIES_OF_THE_RESTAURANT';
}
