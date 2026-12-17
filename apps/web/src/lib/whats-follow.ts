import { api } from './api';
import type { OrderDetail } from './orders';
import { sendWhatsNotice, whatsNoticeOn } from './whats-embed';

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
  if (whatsNoticeOn() && !late) sendWhatsNotice({ name: followed.chat, number: order.number, text });
}
