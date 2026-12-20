'use client';

import { Delete } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatPhone } from '@/lib/orders';

type Kind = 'name' | 'phone' | 'notes';

const LETTERS = ['QWERTYUIOP', 'ASDFGHJKLÇ', 'ZXCVBNM'];
const ACCENTS = 'ÁÂÃÉÊÍÓÔÕÚ';
const DIGITS = '1234567890';

/** "maria da silva" → "Maria da Silva" */
const properName = (s: string) =>
  s.trim().replace(/\s+/g, ' ').split(' ').map((w, i) => (i && /^(da|de|do|das|dos|e)$/i.test(w) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');

const show = (kind: Kind, v: string) => (kind === 'phone' ? formatPhone(v) || v : v);

/**
 * Campo de texto do totem. Tocar abre o teclado do próprio totem em tela cheia, com o que foi digitado sempre à
 * vista: o teclado do Android cobre a tela deitada e mudaria de aparelho para aparelho.
 */
export function TouchField({ kind, label, value, onChange, placeholder, max, className }: {
  kind: Kind;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  max: number;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-field={kind} aria-label={`${label}${value ? `: ${show(kind, value)}` : ''}`} onClick={() => setOpen(true)} className={`block w-full min-w-0 break-words bg-white text-left ${value ? '' : 'text-zinc-400'} ${className}`}>
        {value ? show(kind, value) : placeholder}
      </button>
      {open && (
        <Keyboard
          kind={kind}
          label={label}
          value={value}
          placeholder={placeholder}
          max={max}
          onChange={onChange}
          onClose={() => {
            if (kind === 'name') onChange(properName(value));
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function Keyboard({ kind, label, value, placeholder, max, onChange, onClose }: {
  kind: Kind;
  label: string;
  value: string;
  placeholder: string;
  max: number;
  onChange: (v: string) => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);

  function type(ch: string) {
    if (kind === 'phone') return onChange((value + ch).replace(/\D/g, '').slice(0, max));
    if (ch === ' ') return value && !value.endsWith(' ') ? onChange(`${kind === 'name' ? properName(value) : value} `.slice(0, max)) : undefined;
    // maiúscula só no começo (no nome, de cada palavra)
    const first = !value || (kind === 'name' && value.endsWith(' '));
    onChange((value + (first ? ch.toLocaleUpperCase('pt-BR') : ch.toLocaleLowerCase('pt-BR'))).slice(0, max));
  }
  const erase = () => onChange(value.slice(0, -1));

  // teclado de verdade ligado ao aparelho também funciona
  const keys = useRef({ type, erase, onClose });
  useEffect(() => {
    keys.current = { type, erase, onClose };
  });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === 'Backspace') keys.current.erase();
      else if (e.key === 'Enter' || e.key === 'Escape') keys.current.onClose();
      else if (e.key.length === 1) keys.current.type(e.key);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  }, []);

  // texto comprido: mostra sempre o fim, onde se está digitando
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [value]);

  const key = 'flex min-h-0 min-w-0 items-center justify-center rounded-xl bg-white font-semibold shadow-sm ring-1 ring-zinc-300 active:bg-zinc-300 text-[clamp(1.1rem,5vmin,2.25rem)]';
  const row = (chars: string) => (
    <div key={chars} className="flex min-h-0 max-h-24 flex-1 justify-center gap-1 sm:gap-2">
      {[...chars].map((c) => (
        <button key={c} type="button" onClick={() => type(c)} className={`${key} max-w-28 flex-1`}>
          {c}
        </button>
      ))}
    </div>
  );
  const eraseKey = (
    <button type="button" aria-label="Apagar" onClick={erase} className={`${key} flex-1 bg-zinc-200!`}>
      <Delete aria-hidden className="h-[1.2em] w-[1.2em]" strokeWidth={2} />
    </button>
  );

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={label} className="fixed inset-0 z-[65] flex flex-col bg-zinc-100 text-zinc-900">
      <div className="flex shrink-0 items-end gap-3 border-b border-zinc-200 bg-white p-3 sm:gap-5 sm:p-5 short:p-2!">
        <div className="min-w-0 flex-1">
          <p className="text-base font-medium text-zinc-500 sm:text-xl short:text-sm!">{label}</p>
          <div ref={box} data-typed className="mt-1 max-h-[3.6em] overflow-y-auto break-words rounded-2xl border-2 border-brand px-4 py-2 text-2xl font-semibold leading-tight sm:py-4 sm:text-4xl short:mt-0.5! short:py-1! short:text-2xl!">
            {value ? show(kind, value) : <span className="font-normal text-zinc-400">{placeholder}</span>}
            <span aria-hidden className="ml-0.5 inline-block h-[1em] w-0.5 animate-pulse bg-brand align-[-0.15em]" />
          </div>
        </div>
        <button type="button" onClick={onClose} className="shrink-0 rounded-2xl bg-brand px-6 py-3 text-xl font-bold text-brand-contrast sm:px-10 sm:py-5 sm:text-3xl short:py-2! short:text-xl!">
          Pronto
        </button>
      </div>
      <div className={`mx-auto flex min-h-0 w-full flex-1 flex-col justify-end gap-1 p-2 sm:gap-2 sm:p-4 short:gap-1! short:p-1.5! landscape:justify-center ${kind === 'phone' ? 'max-w-xl' : 'max-w-6xl'}`}>
        {kind === 'phone' ? (
          <>
            {['123', '456', '789'].map(row)}
            <div className="flex min-h-0 max-h-24 flex-1 justify-center gap-1 sm:gap-2">
              <button type="button" onClick={() => onChange('')} className={`${key} max-w-28 flex-1 bg-zinc-200! text-base! sm:text-xl!`}>
                Limpar
              </button>
              <button type="button" onClick={() => type('0')} className={`${key} max-w-28 flex-1`}>
                0
              </button>
              <div className="flex min-w-0 max-w-28 flex-1">{eraseKey}</div>
            </div>
          </>
        ) : (
          <>
            {kind === 'notes' && row(DIGITS)}
            {LETTERS.map(row)}
            {row(ACCENTS)}
            <div className="flex min-h-0 max-h-24 flex-1 gap-1 sm:gap-2">
              <button type="button" onClick={() => onChange('')} className={`${key} flex-1 bg-zinc-200! text-base! sm:text-xl!`}>
                Limpar
              </button>
              {kind === 'notes' && (
                <button type="button" onClick={() => type(',')} className={`${key} w-[10%]`}>
                  ,
                </button>
              )}
              <button type="button" onClick={() => type(' ')} className={`${key} flex-[3] text-base! sm:text-xl!`}>
                Espaço
              </button>
              {eraseKey}
            </div>
          </>
        )}
      </div>
    </div>,
    // dentro do totem, para usar as cores da loja
    document.querySelector('[data-kiosk]') ?? document.body,
  );
}
