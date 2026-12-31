/**
 * Impressão automática (ligada por aparelho, por loja): imprime cada pedido que entra em preparo.
 * Roda no painel todo (avisos globais), não só no quadro de pedidos: funciona em qualquer tela
 * e com a janela minimizada, enquanto o painel estiver aberto.
 */
import { printOrderAuto } from '@/components/orders/order-detail';
import { api } from './api';
import type { BoardOrder } from './orders';
import { hasStations } from './printers';
import { printStations } from './station-tickets';

/** guarda desde quando está ligada (só imprime o que entrar em preparo depois) */
const autoPrintKey = (storeId: string) => `dwl.quadro.imprimir.${storeId}`;
/** pedidos já impressos automaticamente neste aparelho (não repete ao recarregar) */
const printedKey = (storeId: string) => `dwl.quadro.impressos.${storeId}`;
const CHANGED = 'dwl:autoprint-changed';

export const autoPrintSince = (storeId: string) => (typeof window === 'undefined' ? null : localStorage.getItem(autoPrintKey(storeId)));

/** Liga/desliga neste aparelho e avisa o painel. Devolve o novo valor. */
export function setAutoPrint(storeId: string, on: boolean) {
  const since = on ? new Date().toISOString() : null;
  if (since) localStorage.setItem(autoPrintKey(storeId), since);
  else localStorage.removeItem(autoPrintKey(storeId));
  window.dispatchEvent(new Event(CHANGED));
  return since;
}

export function onAutoPrintChange(fn: () => void) {
  window.addEventListener(CHANGED, fn);
  // outra aba ligou/desligou
  const storage = (e: StorageEvent) => e.key?.startsWith('dwl.quadro.imprimir.') && fn();
  window.addEventListener('storage', storage);
  return () => {
    window.removeEventListener(CHANGED, fn);
    window.removeEventListener('storage', storage);
  };
}

function readPrinted(storeId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(printedKey(storeId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const running = new Map<string, Promise<void>>();
/** já há uma busca esperando a vez: ela pega o que mudou até lá */
const waiting = new Set<string>();

/** Imprime os pedidos da loja que entraram em preparo desde que a impressão foi ligada e ainda não saíram. */
export function printDue(storeId: string, storeName: string) {
  // uma busca por vez por loja; eventos em sequência caem na próxima
  const prev = running.get(storeId) ?? Promise.resolve();
  if (waiting.has(storeId)) return prev;
  waiting.add(storeId);
  const next = prev.then(async () => {
    waiting.delete(storeId);
    const on = autoPrintSince(storeId);
    if (!on) return;
    const since = new Date(on).getTime();
    let orders: BoardOrder[];
    try {
      orders = await api<BoardOrder[]>(`/stores/${storeId}/orders/board`);
    } catch {
      return; // sem conexão: tenta no próximo evento ou na reconexão
    }
    // há impressora nos setores: cada um recebe a sua parte (e só o que mudou)
    if (hasStations()) return printStations(storeId, orders, since, (o) => void printOrderAuto(o, storeName));
    const printed = readPrinted(storeId);
    const due = orders.filter(
      (o) => o.status === 'preparing' && new Date(o.preparingAt ?? o.placedAt).getTime() >= since && !printed.includes(o.id),
    );
    if (!due.length) return;
    // marca antes de imprimir: outra aba ou um recarregamento não imprime de novo
    localStorage.setItem(printedKey(storeId), JSON.stringify([...printed, ...due.map((o) => o.id)].slice(-300)));
    due.sort((a, b) => a.number - b.number).forEach((o) => printOrderAuto(o, storeName));
  });
  running.set(storeId, next);
  return next;
}
