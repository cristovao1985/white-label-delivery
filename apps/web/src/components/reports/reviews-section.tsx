'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui';
import { api } from '@/lib/api';

interface ReviewsReport {
  count: number;
  average: number | null;
  byRating: { rating: number; count: number }[];
  latest: { orderId: string; number: number; customerName: string; rating: number; comment: string | null; createdAt: string }[];
}

const stars = (n: number) => (
  <span className="whitespace-nowrap text-amber-500" aria-label={`${n} de 5 estrelas`}>
    {'★'.repeat(n)}
    <span className="text-zinc-300">{'★'.repeat(5 - n)}</span>
  </span>
);

/** Avaliações dos clientes no período (só a loja vê). */
export function ReviewsSection({ storeId, from, to }: { storeId: string; from: string; to: string }) {
  const [data, setData] = useState<{ key: string; report: ReviewsReport } | null>(null);
  const [onlyComments, setOnlyComments] = useState(false);
  const key = `${storeId}|${from}|${to}`;

  useEffect(() => {
    let alive = true;
    api<ReviewsReport>(`/stores/${storeId}/reports/reviews?from=${from}&to=${to}`)
      .then((report) => alive && setData({ key: `${storeId}|${from}|${to}`, report }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [storeId, from, to]);

  const r = data?.key === key ? data.report : null;
  if (!r) return null;
  const max = Math.max(1, ...r.byRating.map((x) => x.count));
  const list = onlyComments ? r.latest.filter((x) => x.comment) : r.latest;

  return (
    <Card title="Avaliações dos clientes">
      {r.count === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">
          Nenhuma avaliação neste período. O cliente avalia no acompanhamento do pedido, depois que ele é concluído.
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-6">
            <div className="text-center">
              <p className="text-4xl font-semibold tabular-nums">{r.average?.toFixed(1).replace('.', ',')}</p>
              {stars(Math.round(r.average ?? 0))}
              <p className="text-xs text-zinc-500">
                {r.count} avaliaç{r.count === 1 ? 'ão' : 'ões'}
              </p>
            </div>
            <ul className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
              {r.byRating.map((x) => (
                <li key={x.rating} className="flex items-center gap-2">
                  <span className="w-4 text-right tabular-nums text-zinc-600">{x.rating}</span>
                  <span className="text-amber-500">★</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-100">
                    <span className="block h-full rounded-full bg-amber-400" style={{ width: `${(x.count / max) * 100}%` }} />
                  </span>
                  <span className="w-8 tabular-nums text-zinc-500">{x.count}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Mais recentes</h3>
              <label className="flex items-center gap-2 text-xs text-zinc-600">
                <input type="checkbox" checked={onlyComments} onChange={(e) => setOnlyComments(e.target.checked)} className="h-4 w-4 accent-[var(--brand-primary)]" />
                Só com comentário
              </label>
            </div>
            <ul className="divide-y divide-zinc-100 text-sm">
              {list.map((x) => (
                <li key={x.orderId} className="flex flex-col gap-0.5 py-2">
                  <div className="flex flex-wrap items-center gap-x-2">
                    {stars(x.rating)}
                    <span className="font-medium">{x.customerName}</span>
                    <span className="text-xs text-zinc-500">
                      pedido #{x.number} · {new Date(x.createdAt).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                    </span>
                  </div>
                  {x.comment && <p className="text-zinc-700">“{x.comment}”</p>}
                </li>
              ))}
              {!list.length && <li className="py-3 text-zinc-500">Nenhum comentário neste período.</li>}
            </ul>
          </div>
        </div>
      )}
    </Card>
  );
}
