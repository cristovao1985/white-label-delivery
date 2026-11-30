'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ApiError, api, formatBRL } from '@/lib/api';
import type { TodaySummary } from '@/lib/reports';

/**
 * Faixa "Hoje" no topo do quadro de pedidos: pedidos, faturamento, ticket médio e cancelados.
 * Recarrega sempre que o quadro muda (refreshKey). Some para quem não pode ver faturamento (atendente).
 */
export function TodayStrip({ storeId, refreshKey }: { storeId: string; refreshKey: unknown }) {
  const [data, setData] = useState<TodaySummary | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api<TodaySummary>(`/stores/${storeId}/reports/today`)
        .then((d) => alive && setData(d))
        .catch((e) => alive && e instanceof ApiError && e.status === 403 && setHidden(true));
    }, 300); // o quadro recarrega em rajadas: espera assentar
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [storeId, refreshKey]);

  if (hidden || !data) return null;

  const items = [
    { label: 'Pedidos hoje', value: String(data.orders), hint: data.open ? `${data.open} em andamento` : undefined },
    { label: 'Faturamento', value: formatBRL(data.revenueCents) },
    { label: 'Ticket médio', value: formatBRL(data.avgTicketCents) },
    { label: 'Cancelados', value: String(data.cancelled), hint: data.cancelled ? formatBRL(data.cancelledCents) : undefined, muted: true },
  ];

  return (
    <div className="-mx-4 flex items-stretch gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
      {items.map((i) => (
        <div key={i.label} className="min-w-28 shrink-0 rounded-xl bg-white px-3 py-1.5 shadow-sm ring-1 ring-zinc-200">
          <p className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">{i.label}</p>
          <p className={`text-lg font-semibold tabular-nums leading-tight ${i.muted ? 'text-zinc-500' : ''}`}>{i.value}</p>
          {i.hint && <p className="text-[11px] text-zinc-500">{i.hint}</p>}
        </div>
      ))}
      <Link
        href={`/painel/relatorios?loja=${storeId}`}
        className="flex shrink-0 items-center rounded-xl px-3 text-sm font-medium text-brand hover:bg-white hover:underline"
      >
        Ver evolução →
      </Link>
    </div>
  );
}
