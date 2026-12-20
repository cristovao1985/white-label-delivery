'use client';

import { useState } from 'react';
import { MAX_WEIGHT_UNITS, WEIGHT_STEP_G } from '@/lib/weight';

const toText = (units: number) => (units ? String(Math.round(units * WEIGHT_STEP_G)) : '');

/** Peso em gramas, digitado pelo balcão (347). O valor guardado é em porções de 100 g (3,47), como o preço. */
export function GramsInput({ value, onChange, label, autoFocus, onEnter }: { value: number; onChange: (units: number) => void; label: string; autoFocus?: boolean; onEnter?: () => void }) {
  const [text, setText] = useState(() => toText(value));
  return (
    <label className="flex h-9 shrink-0 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2 text-sm focus-within:border-brand">
      <input
        autoFocus={autoFocus}
        aria-label={label}
        inputMode="numeric"
        placeholder="0"
        value={text}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const grams = Math.min(Number(e.target.value.replace(/\D/g, '').slice(0, 6)), MAX_WEIGHT_UNITS * WEIGHT_STEP_G);
          setText(grams ? String(grams) : '');
          onChange(grams / WEIGHT_STEP_G);
        }}
        // apagou e saiu: volta o peso que estava valendo
        onBlur={() => setText(toText(value))}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
        className="w-16 bg-transparent text-right font-medium tabular-nums outline-none"
      />
      <span className="text-zinc-500">g</span>
    </label>
  );
}
