'use client';

import { useEffect, useRef } from 'react';
import { accountNumber } from './orders';

/** última comanda aberta: o Enter que alguns leitores mandam depois não pode apertar o botão que ganhou o foco */
let readAt = -1e9;
export const markRead = () => {
  readAt = performance.now();
};

/** Leitor com Caps Lock ligado manda Shift + número (chega como símbolo): vale a tecla. */
const digitOf = (e: KeyboardEvent) => (/^\d$/.test(e.key) ? e.key : e.shiftKey ? (/^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1] ?? '') : '');

/**
 * Leitor de código de barras USB: digita rápido, sem clicar em nenhum campo (com um campo em foco, quem recebe é o campo).
 * A comanda impressa aqui (990 + pedido) abre ao completar os 10 números, mesmo se o leitor não mandar Enter ou for lento.
 * Comanda numerada da loja: o tamanho varia, então termina no Enter.
 */
export function useScanner(onCode: (code: string) => void, enabled = true) {
  const state = useRef({ onCode, enabled });
  useEffect(() => {
    state.current = { onCode, enabled };
  });
  useEffect(() => {
    let code = '';
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && performance.now() - readAt < 600) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const el = e.target as HTMLElement;
      if (!state.current.enabled || e.ctrlKey || e.altKey || e.metaKey || el.closest?.('input, textarea, select, [contenteditable=true]')) return;
      if (e.key === 'Shift') return;
      const at = e.timeStamp;
      if (at - last > (code && ('990'.startsWith(code) || code.startsWith('990')) ? 500 : 100)) code = '';
      last = at;
      const digit = digitOf(e);
      if (digit) {
        code += digit;
        if (accountNumber(code)) {
          markRead();
          state.current.onCode(code);
          code = '';
        }
      } else if (e.key === 'Enter' && code.length >= 2) {
        // sem isto, o Enter do leitor apertaria o botão que estiver em foco
        e.preventDefault();
        e.stopPropagation();
        state.current.onCode(code);
        code = '';
      } else code = '';
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
