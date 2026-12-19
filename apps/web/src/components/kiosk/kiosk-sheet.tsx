'use client';

import { ChevronDown, ChevronLeft } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useSheetBehavior } from '@/components/catalog/sheet';

/** Lista que rola: avisa quando ainda há algo embaixo. Use o ref na caixa que rola (o conteúdo é o primeiro filho). */
export function useMoreBelow() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!el) return;
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 24);
    const size = new ResizeObserver(check);
    size.observe(el);
    if (el.firstElementChild) size.observe(el.firstElementChild);
    el.addEventListener('scroll', check, { passive: true });
    return () => {
      size.disconnect();
      el.removeEventListener('scroll', check);
    };
  }, [el]);
  const down = useCallback(() => el?.scrollBy({ top: el.clientHeight * 0.75, behavior: 'smooth' }), [el]);
  return { ref, more, down };
}

/** letras e botões maiores na tela do totem; no celular (em pé ou deitado), tamanho normal */
const BIG = 'sm:[zoom:1.25] short:[zoom:1]!';

/**
 * Produto no totem: foto e descrição ficam paradas (do lado, com a tela deitada; em cima e pequenas, com a
 * tela em pé) e os complementos têm a sua própria área, visível assim que abre.
 */
export function KioskSheet({ label, photo, info, footer, hasOptions, onClose, children }: {
  label: string;
  photo?: ReactNode;
  info: ReactNode;
  footer: ReactNode;
  /** sem complementos, a foto pode ser grande também com a tela em pé */
  hasOptions: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useSheetBehavior(onClose);
  const { ref, more, down } = useMoreBelow();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 sm:p-5 short:p-2!" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={label} className="flex max-h-full w-full max-w-6xl flex-col overflow-hidden bg-white shadow-xl sm:rounded-3xl">
        <div className="flex min-h-0 flex-1 flex-col landscape:flex-row">
          <div
            data-info
            className={`flex shrink-0 border-zinc-200 landscape:w-[38%] landscape:flex-col landscape:overflow-y-auto landscape:border-r ${hasOptions ? 'items-center portrait:border-b' : 'portrait:flex-col'}`}
          >
            {photo && (
              <div
                className={`shrink-0 overflow-hidden bg-zinc-100 landscape:aspect-[4/3] landscape:w-full short:landscape:aspect-[2/1] ${hasOptions ? 'portrait:m-4 portrait:mr-0 portrait:h-28 portrait:w-28 portrait:rounded-2xl portrait:sm:h-44 portrait:sm:w-44' : 'portrait:aspect-video portrait:w-full'}`}
              >
                {photo}
              </div>
            )}
            <div className={`min-w-0 self-stretch ${hasOptions ? 'flex flex-1 flex-col justify-center landscape:flex-none' : ''} ${BIG}`}>{info}</div>
          </div>
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <div ref={ref} data-options className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className={BIG}>{children}</div>
            </div>
            {more && (
              <button type="button" data-more onClick={down} className="flex shrink-0 items-center justify-center gap-2 border-t border-zinc-200 bg-zinc-900 py-3 text-base font-semibold text-white sm:py-4 sm:text-xl short:py-1.5! short:text-sm!">
                <ChevronDown aria-hidden className="h-5 w-5 motion-safe:animate-bounce sm:h-7 sm:w-7" strokeWidth={2.25} />
                Ver mais opções
              </button>
            )}
          </div>
        </div>
        <div className={`flex shrink-0 items-center gap-3 border-t border-zinc-200 bg-white p-3 short:py-1.5! ${BIG}`}>
          <button type="button" onClick={onClose} aria-label="Voltar" className="flex shrink-0 items-center gap-1 rounded-xl py-3 pl-2 pr-2 font-medium text-zinc-700 ring-1 ring-zinc-300 sm:pr-4">
            <ChevronLeft aria-hidden className="h-5 w-5" strokeWidth={2.25} />
            <span className="hidden sm:inline">Voltar</span>
          </button>
          {footer}
        </div>
      </div>
    </div>
  );
}

/** opções em quadros lado a lado: cabem mais na tela e são fáceis de tocar */
export const kioskList = 'grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2 p-3';
export const kioskTile = (on: boolean) => `rounded-xl border-2 ${on ? 'border-brand bg-brand/10' : 'border-zinc-200 bg-white'}`;
