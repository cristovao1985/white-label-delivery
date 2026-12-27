'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui';
import { api } from '@/lib/api';
import { change, shortDay } from '@/lib/reports';
import { ordersPer100 } from '@/lib/visits';
import { VisitHours } from './visit-hours';
import { VisitsChart } from './visits-chart';

interface VisitsReport {
  from: string;
  to: string;
  today: string;
  /** primeiro dia contado (null: ainda sem visitas) */
  since: string | null;
  days: { day: string; visits: number | null }[];
  visits: number;
  previousVisits: number | null;
  orders: number;
  /** 24 posições, da 0h às 23h (ausentes enquanto a API publicada for a anterior) */
  visitsByHour?: number[];
  ordersByHour?: number[];
}

/** Visitas ao cardápio por dia e quantos pedidos vieram dele. */
export function VisitsSection({ storeId, from, to }: { storeId: string; from: string; to: string }) {
  const [data, setData] = useState<{ storeId: string; report: VisitsReport } | null>(null);

  useEffect(() => {
    let alive = true;
    api<VisitsReport>(`/stores/${storeId}/reports/visits?from=${from}&to=${to}`)
      .then((report) => alive && setData({ storeId, report }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [storeId, from, to]);

  // trocou o período: segura o gráfico anterior até o novo chegar; trocou a loja: some
  const r = data?.storeId === storeId ? data.report : null;
  if (!r) return null;
  const pct = r.previousVisits === null ? null : change(r.visits, r.previousVisits);
  const rate = ordersPer100(r.orders, r.visits);

  return (
    <Card title="Visitas ao cardápio">
      {!r.since || r.since > r.to ? (
        <p className="py-6 text-center text-sm text-zinc-500">
          {r.since ? `As visitas são contadas desde ${shortDay(r.since)}. Escolha um período mais recente.` : 'Nenhuma visita contada ainda. Assim que um cliente abrir o cardápio, ela aparece aqui.'}
        </p>
      ) : (
        <div className="flex flex-col gap-5">
          <dl className="flex flex-wrap gap-x-8 gap-y-3">
            <div>
              <dt className="text-xs text-zinc-500">Visitas</dt>
              <dd className="text-2xl font-semibold">{r.visits.toLocaleString('pt-BR')}</dd>
              {pct !== null && (
                <dd className={`text-xs font-medium ${pct === 0 ? 'text-zinc-500' : pct > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                  {pct > 0 ? '+' : ''}
                  {pct}% <span className="font-normal text-zinc-500">vs. anterior</span>
                </dd>
              )}
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Pedidos pelo cardápio</dt>
              <dd className="text-2xl font-semibold">{r.orders.toLocaleString('pt-BR')}</dd>
            </div>
            {rate !== null && (
              <div>
                <dt className="text-xs text-zinc-500">A cada 100 visitas</dt>
                <dd className="text-2xl font-semibold">
                  {rate} <span className="text-sm font-normal text-zinc-500">{rate === '1' ? 'pedido' : 'pedidos'}</span>
                </dd>
              </div>
            )}
          </dl>
          <VisitsChart days={r.days.map((d) => d.day)} today={r.today} series={[{ label: 'Visitas', color: 'var(--brand-primary)', values: r.days.map((d) => d.visits) }]} />
          {r.visitsByHour && r.ordersByHour && (
            <div className="border-t border-zinc-100 pt-4">
              <h3 className="mb-2 text-sm font-semibold">Horários em que abrem o cardápio</h3>
              <VisitHours
                series={[
                  { label: 'Visitas', color: 'var(--brand-primary)', values: r.visitsByHour },
                  { label: 'Pedidos pelo cardápio', color: '#52525b', values: r.ordersByHour },
                ]}
              />
            </div>
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-zinc-500">
        Cada aparelho conta uma vez por dia, na hora da primeira visita. Quem está com o painel aberto no mesmo navegador não conta.
        {r.since && r.since > r.from && r.since <= r.to && ` Contagem desde ${shortDay(r.since)}.`}
      </p>
    </Card>
  );
}
