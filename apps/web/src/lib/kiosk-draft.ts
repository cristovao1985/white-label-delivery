import type { CartLine } from '@/lib/cart';

/**
 * Pedido em andamento no totem, guardado só nesta aba: se a página recarregar (o cliente arrastou a
 * tela, o navegador atualizou), ele continua de onde parou. Some quando o pedido termina, é cancelado
 * ou fica sem toque pelo mesmo tempo que já apaga a tela: o próximo cliente nunca vê o anterior.
 */
export interface KioskDraft {
  phase: 'type' | 'menu' | 'cart' | 'done';
  type: 'pickup' | 'dine_in';
  lines: CartLine[];
  name: string;
  phone: string;
  /** categoria aberta */
  catId?: string;
  result: { id: string; number: number; totalCents: number; qr: string; points?: number } | null;
}

const KEY = 'dwl.totem.pedido';
const TOUCH_KEY = 'dwl.totem.toque';

export function saveDraft(d: KioskDraft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* sem espaço ou bloqueado: o totem funciona igual, só não recupera depois de recarregar */
  }
}

/** anota a hora do último toque (a validade do pedido guardado) */
export function touchDraft(at: number) {
  try {
    sessionStorage.setItem(TOUCH_KEY, String(at));
  } catch {
    /* idem */
  }
}

export function clearDraft() {
  try {
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(TOUCH_KEY);
  } catch {
    /* idem */
  }
}

/** Pedido guardado, se o último toque foi há menos de maxIdleMs. */
export function loadDraft(maxIdleMs: number): (KioskDraft & { touchedAt: number }) | null {
  try {
    const touchedAt = Number(sessionStorage.getItem(TOUCH_KEY));
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as KioskDraft | null;
    if (d && Array.isArray(d.lines) && Date.now() - touchedAt < maxIdleMs && (d.phase !== 'done' || d.result)) return { ...d, touchedAt };
  } catch {
    /* guardado inválido: começa do zero */
  }
  clearDraft();
  return null;
}
