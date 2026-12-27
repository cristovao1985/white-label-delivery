'use client';

import { Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import type { OrderDetail } from '@/lib/orders';

/** "4 pessoas" com − e +; zero = não informado. */
export function PeopleStepper({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const button = 'flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50 disabled:opacity-40';
  return (
    <span className="inline-flex items-center gap-2" role="group" aria-label="Pessoas na mesa">
      <button type="button" className={button} disabled={value <= 0} onClick={() => onChange(value - 1)} aria-label="Menos uma pessoa">
        <Minus aria-hidden className="h-4 w-4" />
      </button>
      <span aria-live="polite" className="min-w-24 text-center text-sm tabular-nums text-zinc-900">
        {value ? `${value} ${value === 1 ? 'pessoa' : 'pessoas'}` : 'Não informado'}
      </span>
      <button type="button" className={button} disabled={value >= 99} onClick={() => onChange(value + 1)} aria-label="Mais uma pessoa">
        <Plus aria-hidden className="h-4 w-4" />
      </button>
    </span>
  );
}

/** No pedido aberto: muda as pessoas e já mostra quanto dá para cada uma. */
export function OrderPeople({ order, onSaved }: { order: OrderDetail; onSaved: (o: OrderDetail) => void }) {
  const [value, setValue] = useState(order.people ?? 0);
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saved = useRef(onSaved);
  useEffect(() => {
    saved.current = onSaved;
  });

  // vários toques seguidos viram um envio só
  function change(n: number) {
    setValue(n);
    setError('');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api<OrderDetail>(`/orders/${order.id}/people`, { method: 'PUT', json: { people: n || null }, notify: false })
        .then((o) => saved.current(o))
        .catch((e) => {
          setError((e as Error).message);
          setValue(order.people ?? 0);
        });
    }, 500);
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <PeopleStepper value={value} onChange={change} />
      {value > 1 && <span className="text-sm text-zinc-700">{formatBRL(Math.ceil(order.totalCents / value))} para cada</span>}
      <Alert>{error}</Alert>
    </div>
  );
}
