'use client';

import { useEffect, type RefObject } from 'react';

const FIELD = 'input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=true]';

/**
 * Depois de cada ação na tela, o cursor volta para a busca: dá para digitar ou ler a próxima comanda sem clicar nela.
 * Não tira o cursor de outro campo, não age com janela aberta nem com texto selecionado (copiar o telefone), e respeita
 * quem anda pelo teclado. Só em aparelho com mouse: no celular abriria o teclado a cada toque.
 */
export function useReturnFocus(field: RefObject<HTMLInputElement | null>, enabled = true) {
  // a tela mudou e ninguém ficou com o cursor (janela fechou, botão sumiu)
  useEffect(() => {
    if (enabled && (!document.activeElement || document.activeElement === document.body)) back(field.current);
  });
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onClick = (e: MouseEvent) => {
      if (!e.detail) return; // Enter ou espaço num botão também gera clique
      clearTimeout(timer);
      timer = setTimeout(() => back(field.current), 150); // espera a janela abrir ou fechar
    };
    document.addEventListener('click', onClick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', onClick);
    };
  }, [field, enabled]);
}

function back(el: HTMLInputElement | null) {
  if (!el || !el.offsetParent || !window.matchMedia('(pointer: fine)').matches) return;
  if (document.querySelector('[aria-modal="true"]') || document.activeElement?.matches(FIELD)) return;
  if (window.getSelection()?.toString()) return;
  el.focus({ preventScroll: true });
}
