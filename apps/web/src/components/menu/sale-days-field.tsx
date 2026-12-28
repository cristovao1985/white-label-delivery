'use client';

import { WEEK_DAYS } from '@/lib/sale-days';

/** Dias em que o produto é vendido. Lista vazia = todos os dias. */
export function SaleDaysField({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  const chip = (on: boolean) =>
    `min-h-9 rounded-full px-3 py-1 text-sm font-medium ring-1 ${on ? 'bg-brand text-brand-contrast ring-brand' : 'bg-white text-zinc-700 ring-zinc-300 hover:ring-zinc-500'}`;
  const toggle = (day: number) => {
    const next = value.includes(day) ? value.filter((d) => d !== day) : [...value, day];
    onChange(next.length === 7 ? [] : next);
  };
  return (
    <div role="group" aria-label="Dias de venda" className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={!value.length} onClick={() => onChange([])} className={chip(!value.length)}>
          Todos os dias
        </button>
        {WEEK_DAYS.map((d) => (
          <button key={d.day} type="button" aria-pressed={value.includes(d.day)} aria-label={d.name} onClick={() => toggle(d.day)} className={chip(value.includes(d.day))}>
            {d.short}
          </button>
        ))}
      </div>
      {value.length > 0 && (
        <p className="text-xs text-zinc-500">Nos outros dias o cardápio mostra os dias de venda e não deixa pedir. Em Novo pedido, a loja continua podendo lançar.</p>
      )}
    </div>
  );
}
