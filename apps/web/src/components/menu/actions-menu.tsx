'use client';

import { useEffect, useRef } from 'react';

export type MenuAction = { label: string; onClick: () => void; danger?: boolean } | false | null | undefined;

/**
 * Botão "⋯" com as ações secundárias (subir, descer, mover, renomear…).
 * No celular libera espaço na linha e dá uma área de toque maior que setas pequenas.
 */
export function ActionsMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const items = actions.filter((a): a is Exclude<MenuAction, false | null | undefined> => !!a);

  // fecha ao tocar fora
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  return (
    <details ref={ref} className="relative shrink-0">
      <summary
        aria-label={label}
        title={label}
        className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg text-lg leading-none text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 [&::-webkit-details-marker]:hidden"
      >
        ⋯
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-52 overflow-hidden rounded-xl bg-white py-1 text-sm shadow-lg ring-1 ring-zinc-200">
        {items.map((a) => (
          <button
            key={a.label}
            type="button"
            onClick={() => {
              if (ref.current) ref.current.open = false;
              a.onClick();
            }}
            className={`block w-full px-4 py-2.5 text-left hover:bg-zinc-50 ${a.danger ? 'text-red-600' : 'text-zinc-800'}`}
          >
            {a.label}
          </button>
        ))}
      </div>
    </details>
  );
}
