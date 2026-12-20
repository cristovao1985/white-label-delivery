import { api } from './api';
import type { OrderDetail } from './orders';
import { ASKS_ELSEWHERE, reviewInvite } from './review-link';
import { sendWhatsNotice, whatsNoticeOn, whatsStore } from './whats-embed';

/**
 * Pedido lançado na janela do WhatsApp (pela equipe ou pelo robô): o cliente recebe cada etapa na mesma conversa.
 * A ligação pedido → conversa fica neste computador, o mesmo que tem o WhatsApp aberto; assim ninguém avisa em dobro.
 */
const KEY = 'dwl.whats.acompanhar';
/** tempo para desfazer um toque errado, e para juntar mudanças seguidas em um aviso só */
const WAIT_MS = 8000;
const KEEP_MS = 24 * 3_600_000;
/** pedido esquecido aberto e concluído no fim do dia: "entregue" horas depois só confunde */
const LATE_MS = 4 * 3_600_000;

interface Followed {
  storeId: string;
  chat: string;
  /** última etapa que o cliente já sabe */
  step: number;
  at: number;
}
type Book = Record<string, Followed>;
function read(): Book {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Book;
    return Object.fromEntries(Object.entries(all).filter(([, f]) => Date.now() - f.at < KEEP_MS));
  } catch {
    return {};
  }
}
const write = (book: Book) => localStorage.setItem(KEY, JSON.stringify(book));

const LAST = 4;
/** Mesmos textos do aviso no celular de quem pede pelo catálogo (apps/api/src/push). */
function stage(o: OrderDetail): { step: number; text: string } {
  const n = `#${o.number}`;
  switch (o.status) {
    case 'preparing':
      return { step: 1, text: `Seu pedido ${n} está sendo preparado.` };
    case 'dispatch':
      if (o.type !== 'delivery') return { step: 2, text: o.type === 'pickup' ? `Seu pedido ${n} está pronto para retirar!` : `Seu pedido ${n} está pronto!` };
      return o.routeStarted ? { step: 3, text: `Seu pedido ${n} saiu para entrega.` } : { step: 2, text: `Seu pedido ${n} está pronto e sai para entrega em instantes.` };
    case 'completed':
      return { step: LAST, text: o.type === 'delivery' ? `Pedido ${n} entregue. Bom apetite!` : `Pedido ${n} finalizado. Obrigado!` };
    case 'cancelled':
      return { step: LAST, text: `Seu pedido ${n} foi cancelado.${o.cancelReason ? ` Motivo: ${o.cancelReason}` : ''}` };
    default:
      return { step: 0, text: '' };
  }
}

/** Começa a acompanhar; o cliente acabou de receber o resumo, então a etapa de agora ele já sabe. */
export function followWhatsOrder(order: Pick<OrderDetail, 'id' | 'status'>, storeId: string, chat: string) {
  write({ ...read(), [order.id]: { storeId, chat, step: order.status === 'preparing' ? 1 : 0, at: Date.now() } });
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** O pedido mudou: confere daqui a pouco e avisa se andou para a frente. */
export function whatsOrderChanged(orderId: string) {
  if (!read()[orderId]) return;
  clearTimeout(timers.get(orderId));
  timers.set(orderId, setTimeout(() => void check(orderId), WAIT_MS));
}
/** Conectou (ou reconectou): confere o que mudou enquanto a janela estava fora. */
export function checkWhatsOrders(storeId: string) {
  for (const [id, f] of Object.entries(read())) if (f.storeId === storeId) whatsOrderChanged(id);
}

async function check(orderId: string) {
  timers.delete(orderId);
  const order = await api<OrderDetail>(`/orders/${orderId}`, { notify: false }).catch(() => null);
  const book = read();
  const followed = book[orderId];
  if (!order || !followed) return; // sem rede: confere de novo ao reconectar
  const { step, text } = stage(order);
  if (step <= followed.step) return;
  if (step === LAST) delete book[orderId];
  else followed.step = step;
  write(book);
  const late = order.status === 'completed' && Date.now() - followed.at > LATE_MS;
  if (!whatsNoticeOn() || late) return;
  const invite = order.status === 'completed' ? await askReview(orderId) : '';
  sendWhatsNotice({ name: followed.chat, number: order.number, text: text + invite });
}

/** Convite para avaliar, ou vazio quando não é para pedir. A Oxe garante um por pedido. */
async function askReview(orderId: string) {
  const r = await api<{ brand: { slug: string; customDomain: string | null } | null }>(`/orders/${orderId}/review-ask`, { method: 'POST', notify: false, ownError: true }).catch(() => null);
  return r?.brand ? `\n\n${reviewInvite(r.brand, orderId)}` : '';
}

/** espera mais que o aviso de etapa: se outro computador acompanha este pedido, é ele quem pede */
const REVIEW_MS = 20_000;
/** Pedido feito fora do WhatsApp (cardápio, telefone, balcão…) e concluído agora: pede a avaliação na conversa do cliente. */
export function whatsReviewSoon(orderId: string, storeId: string, channel: string) {
  // o WhatsApp aberto é o da loja escolhida na coluna de pedidos
  if (ASKS_ELSEWHERE.has(channel) || storeId !== whatsStore() || read()[orderId]) return;
  const key = `avaliar:${orderId}`;
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(async () => {
      timers.delete(key);
      if (!whatsNoticeOn()) return;
      const order = await api<OrderDetail>(`/orders/${orderId}`, { notify: false }).catch(() => null);
      if (!order?.customerPhone || order.status !== 'completed') return;
      const invite = await askReview(orderId);
      if (invite) sendWhatsNotice({ name: '', phone: order.customerPhone, number: order.number, text: stage(order).text + invite });
    }, REVIEW_MS),
  );
}
