'use client';

import { auth, formatBRL } from './api';
import type { CategoryStation } from './kitchen';
import { fold } from './text';

export type OrderStatus = 'placed' | 'preparing' | 'dispatch' | 'completed' | 'cancelled';
import { sourceLabel } from './order-source';

export type OrderChannel =
  | 'catalog'
  | 'counter'
  | 'phone'
  | 'whatsapp'
  | 'instagram'
  | 'facebook'
  | 'ifood'
  | 'ninety_nine_food'
  | 'quero'
  | 'rappi'
  | 'aiqfome'
  | 'totem'
  | 'other';

export interface BoardOrder {
  id: string;
  number: number;
  status: OrderStatus;
  channel: OrderChannel;
  externalDisplayId: string | null;
  type: 'delivery' | 'pickup' | 'dine_in';
  customerName: string;
  customerPhone: string | null;
  deliveryAddress: {
    street: string;
    number: string;
    complement: string | null;
    reference: string | null;
    neighborhood: string;
    city: string;
    zipCode: string | null;
  } | null;
  tableLabel: string | null;
  /** pessoas na mesa (vazio = não informado) */
  people?: number | null;
  /** quando o garçom pediu a conta da mesa */
  billRequestedAt?: string | null;
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  /** cupom usado no catálogo */
  couponCode?: string | null;
  totalCents: number;
  paymentMethod: 'cash' | 'credit_card' | 'debit_card' | 'pix' | 'voucher' | 'online' | 'marketplace' | 'tab' | null;
  /** bandeira do vale-refeição que o cliente escolheu */
  paymentBrand?: string | null;
  /** pago em mais de uma forma: quanto em cada uma (paymentMethod é a maior) */
  paymentParts?: PaymentPart[] | null;
  changeForCents: number | null;
  isPaid: boolean;
  notes: string | null;
  cancelReason: string | null;
  placedAt: string;
  preparingAt: string | null;
  dispatchedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  estimatedReadyAt: string | null;
  estimatedDeliveryAt: string | null;
  updatedAt: string;
  /** pedido agendado pelo cliente: quando ele quer receber/retirar */
  scheduledFor?: string | null;
  /** usou o prêmio do cartão fidelidade (valor em discountCents) */
  loyaltyReward?: boolean;
  /** usou pontos: quantos e o prêmio (valor em discountCents) */
  pointsUsed?: number;
  pointsReward?: string | null;
  /** pedido do catálogo: de qual link o cliente veio (instagram, facebook…) */
  source?: string | null;
  /** entregador da rota (null = ainda não saiu ou não é entrega) */
  courierName: string | null;
  /** taxa de serviço (mesa, quando a loja cobra) */
  serviceFeeCents?: number;
  /** taxa extra em valor (ex.: taxa de outra plataforma) */
  extraFeeCents?: number;
  waiterId?: string | null;
  waiterName?: string | null;
  /** monitor da cozinha: todas as telas marcaram pronto */
  kitchenReadyAt?: string | null;
  /** a loja marca "pronto" no monitor e este pedido (no local ou retirada) ainda não foi marcado */
  kitchenPending?: boolean;
  /** o cliente pediu para cancelar e a loja ainda não respondeu */
  cancelAskedAt?: string | null;
  /** rota aberta do pedido já saiu? (null = não está numa rota aberta) */
  routeStarted?: boolean | null;
  items: {
    id: string;
    productId: string | null;
    pizza: { categoryId: string; sizeId: string; flavorIds: string[] } | null;
    name: string;
    /** no fracionado, porções de 100 g */
    quantity: number;
    soldByWeight?: boolean;
    unitPriceCents: number;
    totalCents: number;
    notes: string | null;
    /** setor de preparo (impressora e monitor) */
    station?: CategoryStation;
    /** quem lançou cada parte do item no painel (vazio: pedido do cliente ou anterior a este registro) */
    launchedBy?: { userId: string | null; name: string; quantity: number; at: string }[];
    options: { optionId: string | null; groupName: string; name: string; quantity: number; unitPriceCents: number }[];
  }[];
}

/** alteração em pedido já encerrado ou de caixa fechado; before/after só com os campos que mudaram */
export interface OrderChange {
  reason: string | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  createdAt: string;
  changedByName: string | null;
}

export interface OrderHistory {
  from: string;
  to: string;
  today: string;
  count: number;
  /** só para gerente e dono */
  totals: { orders: number; revenueCents: number; cancelled: number; unpaidCents: number } | null;
  orders: HistoryOrder[];
}

export interface HistoryOrder {
  id: string;
  number: number;
  placedAt: string;
  /** dia de operação da loja */
  day: string;
  status: BoardOrder['status'];
  channel: BoardOrder['channel'];
  source: BoardOrder['source'];
  externalDisplayId: string | null;
  type: BoardOrder['type'];
  tableLabel: string | null;
  customerName: string;
  customerPhone: string | null;
  paymentMethod: BoardOrder['paymentMethod'];
  paymentParts?: PaymentPart[] | null;
  isPaid: boolean;
  subtotalCents: number;
  deliveryFeeCents: number;
  serviceFeeCents: number;
  extraFeeCents: number;
  discountCents: number;
  totalCents: number;
  cancelReason: string | null;
  itemsText: string | null;
  changed: boolean;
}

export interface OrderDetail extends BoardOrder {
  /** veio pela integração: itens e valores são os da plataforma */
  fromPlatform?: boolean;
  changes?: OrderChange[];
  /** lançado pela leitura da comanda de papel: número e foto tirada na leitura */
  paperTabNumber?: number | null;
  /** fiado: quanto já foi recebido deste pedido */
  tabPaidCents?: number;
  storeId?: string;
  paperTabPhoto?: string | null;
  /** ponto de entrega no mapa e de onde veio (gps = enviado pelo cliente no catálogo) */
  locationSource?: 'geocoded' | 'approximate' | 'manual' | 'gps' | null;
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  history: { fromStatus: OrderStatus | null; toStatus: OrderStatus; reason: string | null; createdAt: string; changedByName: string | null }[];
  /** o cliente pediu para cancelar pelo WhatsApp (atendente de IA) */
  cancelRequest?: { cancelRequestedAt: string; cancelReason: string | null; cancelAnswer: 'accepted' | 'refused' | null } | null;
  /** pedido do Quero Delivery: o que já foi avisado para a Quero */
  quero?: {
    deliveredBy: string | null;
    confirmedAt: string | null;
    dispatchedAt: string | null;
    completedAt: string | null;
    cancelledAt: string | null;
    syncPending: boolean;
    lastError: string | null;
  } | null;
  /** pedido do iFood: etapas avisadas, código de retirada e pedido de cancelamento do cliente */
  ifood?: {
    deliveredBy: string | null;
    pickupCode: string | null;
    phoneNumber: string | null;
    phoneLocalizer: string | null;
    phoneLocalizerUntil: string | null;
    confirmedAt: string | null;
    preparationStartedAt: string | null;
    dispatchedAt: string | null;
    cancelledAt: string | null;
    disputeId: string | null;
    disputeMessage: string | null;
    disputeExpiresAt: string | null;
    disputeAnswered: string | null;
    syncPending: boolean;
    lastError: string | null;
  } | null;
  /** pedido da 99Food: etapas avisadas, códigos e pedido de cancelamento do cliente */
  ninetyNine?: {
    nnOrderId: string;
    orderIndex: number | null;
    /** 0 retirada, 1 entrega da 99, 2 entrega da loja */
    deliveryType: number | null;
    fulfillmentMode: number | null;
    handoverCode: string | null;
    takeawayCode: string | null;
    virtualPhone: string | null;
    phoneLocator: string | null;
    confirmedAt: string | null;
    readyAt: string | null;
    dispatchedAt?: string | null;
    deliveredAt: string | null;
    cancelledAt: string | null;
    cancelApplyId: string | null;
    cancelApplyReason: string | null;
    cancelApplyUntil: string | null;
    cancelApplyAnswered: string | null;
    syncPending: boolean;
    lastError: string | null;
  } | null;
}

/**
 * Etapa mostrada no painel. "consuming" é o pedido de mesa ou comanda já servido: no banco é "dispatch",
 * como a entrega que saiu, mas para a loja o cliente está comendo e a conta segue aberta.
 * Balcão sem mesa segue o caminho da retirada: pronto vai para Entrega.
 */
export type Stage = OrderStatus | 'consuming';
type Staged = { status: OrderStatus; type: BoardOrder['type']; tableLabel: string | null | undefined };
export const stageOf = (o: Staged): Stage => (o.status === 'dispatch' && o.type === 'dine_in' && o.tableLabel ? 'consuming' : o.status);
export const statusOfStage = (s: Stage): OrderStatus => (s === 'consuming' ? 'dispatch' : s);

export const COLUMNS: { status: Stage; title: string; hint?: string }[] = [
  { status: 'placed', title: 'Pedido', hint: 'novos, aguardando aceite' },
  { status: 'preparing', title: 'Fazendo' },
  { status: 'consuming', title: 'Consumindo', hint: 'servido, com a conta aberta' },
  { status: 'dispatch', title: 'Entrega', hint: 'saiu para entrega, retirada ou balcão' },
  { status: 'completed', title: 'Concluído', hint: 'últimas 12 h' },
  { status: 'cancelled', title: 'Cancelado', hint: 'últimas 12 h' },
];

export const STATUS_LABEL: Record<Stage, string> = {
  placed: 'Pedido',
  preparing: 'Fazendo',
  consuming: 'Consumindo',
  dispatch: 'Entrega',
  completed: 'Concluído',
  cancelled: 'Cancelado',
};

/** Nome da etapa deste pedido (na mesa, a entrega vira Consumindo). */
export const stageLabel = (o: Staged) => STATUS_LABEL[stageOf(o)];

/** Próxima etapa e o texto do botão de avançar. */
export const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: (o: BoardOrder) => string }>> = {
  placed: { to: 'preparing', label: () => 'Aceitar' },
  preparing: { to: 'dispatch', label: (o) => (o.type === 'delivery' ? 'Despachar' : o.type === 'dine_in' && o.tableLabel ? 'Servido' : 'Pronto') },
  dispatch: { to: 'completed', label: (o) => (o.type === 'delivery' ? 'Entregue' : o.type === 'dine_in' && !o.isPaid ? 'Fechar conta' : 'Finalizar') },
};

/** Somar produtos: conta aberta da própria loja. Entrega e fiado, só o caixa (mesma regra da API). */
export const mayAddItems = (o: BoardOrder & { fromPlatform?: boolean }, cashier: boolean) =>
  (o.status === 'placed' || o.status === 'preparing' || o.status === 'dispatch') &&
  !o.isPaid &&
  !o.fromPlatform &&
  !['ifood', 'ninety_nine_food', 'quero'].includes(o.channel) &&
  (cashier || (o.type !== 'delivery' && o.paymentMethod !== 'tab'));

/** Mesmas regras da API (avançar livre, voltar uma etapa), para o arrastar e soltar recusar na hora. */
export const ALLOWED: Record<OrderStatus, OrderStatus[]> = {
  placed: ['preparing', 'dispatch', 'completed', 'cancelled'],
  preparing: ['dispatch', 'completed', 'placed', 'cancelled'],
  dispatch: ['completed', 'preparing', 'cancelled'],
  completed: ['dispatch'],
  cancelled: [],
};

export const CHANNEL: Record<OrderChannel, { label: string; className: string }> = {
  catalog: { label: 'Catálogo', className: 'bg-brand/15 text-zinc-800' },
  counter: { label: 'Balcão', className: 'bg-zinc-200 text-zinc-700' },
  phone: { label: 'Telefone', className: 'bg-sky-100 text-sky-800' },
  whatsapp: { label: 'WhatsApp', className: 'bg-emerald-100 text-emerald-800' },
  instagram: { label: 'Instagram', className: 'bg-pink-100 text-pink-800' },
  facebook: { label: 'Facebook', className: 'bg-blue-100 text-blue-800' },
  ifood: { label: 'iFood', className: 'bg-red-600 text-white' },
  ninety_nine_food: { label: '99Food', className: 'bg-yellow-400 text-zinc-900' },
  quero: { label: 'Quero Delivery', className: 'bg-rose-600 text-white' },
  rappi: { label: 'Rappi', className: 'bg-orange-500 text-white' },
  aiqfome: { label: 'aiqfome', className: 'bg-purple-600 text-white' },
  totem: { label: 'Totem', className: 'bg-indigo-100 text-indigo-800' },
  other: { label: 'Outro', className: 'bg-zinc-200 text-zinc-700' },
};

/** "Catálogo · Instagram" quando o pedido do catálogo veio de um link marcado */
export const channelLabel = (o: { channel: OrderChannel; source?: string | null }) =>
  `${CHANNEL[o.channel]?.label ?? o.channel}${o.source ? ` · ${sourceLabel(o.source)}` : ''}`;

export const TYPE_LABEL = { delivery: 'Entrega', pickup: 'Retirada', dine_in: 'No local' } as const;

export const PAYMENT_LABEL: Record<NonNullable<BoardOrder['paymentMethod']>, string> = {
  cash: 'Dinheiro',
  pix: 'Pix',
  credit_card: 'Crédito',
  debit_card: 'Débito',
  voucher: 'Vale-refeição',
  online: 'Pago online',
  marketplace: 'Pago no app',
  tab: 'Fiado',
};

export interface PaymentPart {
  id?: string;
  method: string;
  cents: number;
  /** quem pagou esta parte */
  name?: string;
  at?: string;
}
/** Já recebido de uma conta ainda aberta (cada pessoa pagando a sua parte). */
export const receivedCents = (o: { isPaid?: boolean; paymentParts?: PaymentPart[] | null }) => (o.isPaid ? 0 : (o.paymentParts ?? []).reduce((n, p) => n + p.cents, 0));
/** "Pix R$ 20,00 + Dinheiro R$ 10,00" */
export const partsText = (parts: PaymentPart[]) => parts.map((p) => `${PAYMENT_LABEL[p.method as keyof typeof PAYMENT_LABEL] ?? p.method} ${formatBRL(p.cents)}${p.name ? ` (${p.name})` : ''}`).join(' + ');

/** "Crédito", "Vale-refeição Alelo": a bandeira só vale enquanto a forma for o vale. */
export const paymentName = (o: { paymentMethod: string | null; paymentBrand?: string | null; paymentParts?: PaymentPart[] | null; isPaid?: boolean; totalCents?: number }) =>
  o.paymentParts?.length ? (o.isPaid === false ? `Recebido ${formatBRL(receivedCents(o))}, falta ${formatBRL((o.totalCents ?? 0) - receivedCents(o))}` : partsText(o.paymentParts)) : o.paymentMethod ? `${PAYMENT_LABEL[o.paymentMethod as keyof typeof PAYMENT_LABEL] ?? o.paymentMethod}${o.paymentMethod === 'voucher' && o.paymentBrand ? ` ${o.paymentBrand}` : ''}` : '';

/** Formas para escolher na hora de receber (fiado tem baixa própria). */
export const RECEIVE_METHODS = ['pix', 'cash', 'credit_card', 'debit_card', 'voucher', 'marketplace', 'online'] as const;
export type ReceiveMethod = (typeof RECEIVE_METHODS)[number];

/** Para concluir: forma de pagamento definida e pago (fiado fica a receber até a baixa). */
export const needsPayment = (o: { paymentMethod: string | null; isPaid: boolean }) => !o.paymentMethod || (!o.isPaid && o.paymentMethod !== 'tab');

/** "11987654321" -> "(11) 98765-4321" */
export function formatPhone(raw: string | null) {
  const d = (raw ?? '').replace(/\D/g, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return raw ?? '';
}

export const minutesSince =(iso: string, now: number) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
/** "hoje 19:30", "amanhã 12:00", "sáb. 06/12 19:30" */
export function scheduleLabel(iso: string, now = Date.now()) {
  const d = new Date(iso);
  const day = (t: number) => new Date(t).toDateString();
  const prefix =
    day(d.getTime()) === day(now)
      ? 'hoje'
      : day(d.getTime()) === day(now + 86_400_000)
        ? 'amanhã'
        : d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace(',', '');
  return `${prefix} ${clock(iso)}`;
}

/** Desconto do pedido: cupom, cartão fidelidade ou manual */
export const discountLabel = (o: Pick<BoardOrder, 'couponCode' | 'loyaltyReward' | 'pointsUsed' | 'pointsReward'>) =>
  o.pointsUsed ? `Troca de pontos (${o.pointsReward})` : o.loyaltyReward ? 'Desconto (cartão fidelidade)' : o.couponCode ? `Desconto (cupom ${o.couponCode})` : 'Desconto';

export const clock = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');

// ------------------------------------------------------------------ tempo real

export interface OrderEvent {
  op: 'INSERT' | 'UPDATE';
  orderId: string;
  number: number;
  status: OrderStatus;
  channel: OrderChannel;
  /** a conta desta mesa acabou de ser pedida */
  bill?: true;
  tableLabel?: string | null;
}

/** Pediram a conta e ainda falta pagar. */
export const billAsked = (o: Pick<BoardOrder, 'billRequestedAt' | 'isPaid' | 'paymentMethod' | 'status'>) =>
  !!o.billRequestedAt && !o.isPaid && o.paymentMethod !== 'tab' && o.status !== 'completed' && o.status !== 'cancelled';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/**
 * Conecta no stream de pedidos (Server-Sent Events) usando fetch, para mandar o token
 * no cabeçalho (EventSource não permite). Reconecta sozinho se a conexão cair.
 * Retorna uma função para desconectar.
 */
export function subscribeOrders(
  storeId: string,
  handlers: { onEvent: (e: OrderEvent) => void; onStatus: (connected: boolean) => void },
) {
  return subscribeStream(`/stores/${storeId}/orders/stream`, () => `Bearer ${auth.token}`, handlers);
}

/** O mesmo stream com outro acesso (ex.: aparelho do monitor da cozinha). */
export function subscribeStream(
  path: string,
  authorization: () => string,
  handlers: { onEvent: (e: OrderEvent) => void; onStatus: (connected: boolean) => void; onUnauthorized?: () => void },
) {
  const ctrl = new AbortController();
  let retry = 1000;

  async function run() {
    while (!ctrl.signal.aborted) {
      try {
        const res = await fetch(`${API_URL}${path}`, {
          headers: { Authorization: authorization(), Accept: 'text/event-stream' },
          signal: ctrl.signal,
        });
        if (res.status === 401 && handlers.onUnauthorized) {
          handlers.onUnauthorized();
          return;
        }
        if (!res.ok || !res.body) throw new Error(String(res.status));
        handlers.onStatus(true);
        retry = 1000;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            const type = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (type === 'order' && data) handlers.onEvent(JSON.parse(data));
          }
        }
      } catch {
        // cai aqui ao desconectar ou se a rede falhar
      }
      if (ctrl.signal.aborted) break;
      handlers.onStatus(false);
      await new Promise((r) => setTimeout(r, retry));
      retry = Math.min(retry * 2, 30_000);
    }
  }
  run();
  return () => ctrl.abort();
}

// ---------------------------------------------------------------- alerta sonoro

/** Preferência de som (ligado por padrão), a mesma no quadro e nos avisos do painel. */
export const SOUND_KEY = 'dwl.kanban.sound';
export const soundEnabled = () => typeof window !== 'undefined' && localStorage.getItem(SOUND_KEY) !== '0';

/** Loja aberta no quadro de pedidos agora: o quadro já avisa dela, o aviso global não repete. */
let boardStoreId: string | null = null;
export const setBoardStore = (id: string | null) => {
  boardStoreId = id;
};
export const getBoardStore = () => boardStoreId;

/** Número da comanda sem os zeros à esquerda: o código de barras "000012" é a comanda "12". */
export const cleanTab = (s: string) => {
  const t = s.trim();
  return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/, '') : t;
};

/**
 * Código de barras da comanda impressa: 990 + o número do pedido, em 10 dígitos. Aponta para a conta, e não para a
 * mesa; o começo 990 não se confunde com a comanda numerada que a loja já usa.
 */
export const accountCode = (orderNumber: number) => `990${String(orderNumber).padStart(7, '0')}`;
export const accountNumber = (code: string) => {
  const m = /^990(\d{7})$/.exec(code.trim());
  return m ? Number(m[1]) : null;
};
/** como chamar o que foi lido: "Comanda 12" ou "Comanda do pedido #345" */
export const tabName = (code: string) => {
  const n = accountNumber(code);
  return n ? `Comanda do pedido #${n}` : `Comanda ${cleanTab(code)}`;
};

/** Mesa aberta pela equipe, com o cliente ainda sem pedir nada. */
export const isEmptyTable = (o: Pick<BoardOrder, 'type' | 'status' | 'items'>) => o.type === 'dine_in' && o.status === 'dispatch' && !o.items.length;

/** Pedidos de mesa ainda abertos com esta mesa/comanda. A comanda já paga fica livre para o próximo cliente. */
export function openTabs(orders: BoardOrder[], code: string) {
  const tab = cleanTab(code).toLowerCase();
  if (!tab) return [];
  const number = accountNumber(tab);
  if (number) return orders.filter((o) => o.type === 'dine_in' && o.status !== 'completed' && o.status !== 'cancelled' && o.number === number);
  return orders.filter((o) => o.type === 'dine_in' && o.status !== 'completed' && o.status !== 'cancelled' && !!o.tableLabel && cleanTab(o.tableLabel).toLowerCase() === tab);
}

/** Texto pesquisável do pedido: número, cliente, telefone, endereço, plataforma, pagamento, mesa/comanda, entregador e itens. */
function searchText(o: BoardOrder) {
  const a = o.deliveryAddress;
  return fold(
    [
      `#${o.number}`,
      o.customerName,
      o.customerPhone ?? '',
      a ? [a.street, a.number, a.complement, a.neighborhood, a.reference].filter(Boolean).join(' ') : '',
      CHANNEL[o.channel]?.label ?? o.channel,
      o.source ? sourceLabel(o.source) : '',
      o.externalDisplayId ?? '',
      paymentName(o),
      o.isPaid ? 'pago' : 'a receber',
      TYPE_LABEL[o.type],
      o.tableLabel ? `mesa ${o.tableLabel} comanda ${o.tableLabel}` : '',
      o.courierName ?? '',
      o.items.map((i) => i.name).join(' '),
    ].join(' | '),
  );
}

/**
 * Busca do quadro: cada palavra digitada precisa aparecer no pedido (em qualquer campo).
 * Número só com dígitos também acha pelo telefone ("9999" acha "(87) 99999-0000").
 */
export function matchesSearch(o: BoardOrder, query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = searchText(o);
  const phone = (o.customerPhone ?? '').replace(/\D/g, '');
  return words.every((w) => text.includes(w) || (/^\d{3,}$/.test(w) && phone.includes(w)));
}

/** Sem nome do cliente, o pedido já se chama "Mesa 6": não repetir a mesa embaixo. */
export const namedByTable = (o: { customerName: string; tableLabel?: string | null }) =>
  !!o.tableLabel && o.customerName.trim().toLowerCase() === `mesa ${o.tableLabel}`.toLowerCase();
