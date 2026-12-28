import type { CartLine } from '@/lib/cart';

/** Item escolhido e ainda não enviado. */
export interface DraftLine extends CartLine {
  /** valor na hora: vale o preço digitado */
  openPrice?: boolean;
}

/** rascunho velho não volta: a mesa já é de outra pessoa */
const KEEP_MS = 3 * 3600 * 1000;
const keyOf = (storeId: string, place: string) => `dwl.garcom.itens.${storeId}.${place}`;

/** Itens de uma mesa guardados no aparelho: a tela apagou ou a internet caiu, e nada se perde. */
export function readDraft(storeId: string, place: string): DraftLine[] {
  try {
    const v = JSON.parse(localStorage.getItem(keyOf(storeId, place)) ?? 'null') as { at: number; lines: DraftLine[] } | null;
    return v && Date.now() - v.at < KEEP_MS && Array.isArray(v.lines) ? v.lines : [];
  } catch {
    return [];
  }
}

export function writeDraft(storeId: string, place: string, lines: DraftLine[]) {
  if (lines.length) localStorage.setItem(keyOf(storeId, place), JSON.stringify({ at: Date.now(), lines }));
  else localStorage.removeItem(keyOf(storeId, place));
}
