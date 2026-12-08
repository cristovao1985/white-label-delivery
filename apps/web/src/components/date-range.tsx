'use client';

import { useState } from 'react';

/**
 * Período escolhido à mão: data inicial e final (AAAA-MM-DD).
 * Só avisa quando as duas datas estão preenchidas e em ordem; "Aplicar" evita recarregar a cada dígito.
 */
export function DateRange({
  from,
  to,
  max,
  onApply,
}: {
  from: string;
  to: string;
  /** maior data permitida (normalmente hoje) */
  max?: string;
  onApply: (from: string, to: string) => void;
}) {
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  const invalid = !a || !b || a > b;
  const changed = a !== from || b !== to;
  return (
    <form
      className="flex flex-wrap items-end gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) onApply(a, b);
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-xs text-zinc-500">De</span>
        <input type="date" value={a} max={b || max} onChange={(e) => setA(e.target.value)} className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-zinc-500">Até</span>
        <input type="date" value={b} min={a} max={max} onChange={(e) => setB(e.target.value)} className="rounded-lg border border-zinc-300 bg-white px-2 py-1.5" />
      </label>
      <button
        type="submit"
        disabled={invalid || !changed}
        className="rounded-lg bg-zinc-900 px-3 py-1.5 font-medium text-white disabled:opacity-40"
      >
        Aplicar
      </button>
      {a && b && a > b && <span className="text-xs text-red-600">A data inicial é depois da final.</span>}
    </form>
  );
}

/** Hoje no relógio do aparelho (AAAA-MM-DD). */
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
