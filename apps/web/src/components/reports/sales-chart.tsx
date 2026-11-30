'use client';

import { useState } from 'react';
import { formatBRL } from '@/lib/api';
import { shortDay, type SalesReport } from '@/lib/reports';

export type ChartMetric = 'revenueCents' | 'orders';

/** Escala "bonita" para o eixo: 0, 500, 1.000, 1.500… */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s * 4 >= v) ?? 10 * pow;
  return step * 4;
}

const axisLabel = (v: number, metric: ChartMetric) =>
  metric === 'orders' ? String(v) : v >= 100_000 ? `R$ ${(v / 100_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : `R$ ${Math.round(v / 100)}`;

/** Barras por dia. Passe o mouse (ou toque) numa barra para ver os números do dia. */
export function SalesChart({ report, metric }: { report: SalesReport; metric: ChartMetric }) {
  const [active, setActive] = useState<number | null>(null);
  const days = report.days;
  const max = niceMax(Math.max(...days.map((d) => d[metric])));
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  // rótulos do eixo X: todos até 14 dias; depois, um a cada N
  const every = days.length <= 14 ? 1 : Math.ceil(days.length / 10);
  const shown = active ?? days.length - 1;
  const d = days[shown];

  return (
    <div className="flex flex-col gap-3">
      {/* dia em destaque */}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
        <span className="font-medium">
          {shortDay(d.day, true)}
          {d.day === report.today && <span className="ml-1 text-xs font-normal text-zinc-500">(hoje, até agora)</span>}
        </span>
        <span>
          <span className="text-zinc-500">Faturamento </span>
          <strong className="tabular-nums">{formatBRL(d.revenueCents)}</strong>
        </span>
        <span>
          <span className="text-zinc-500">Pedidos </span>
          <strong className="tabular-nums">{d.orders}</strong>
        </span>
        {d.cancelled > 0 && <span className="text-zinc-500">{d.cancelled} cancelado(s)</span>}
      </div>

      <div className="flex gap-2 pt-4">
        {/* eixo Y */}
        <div className="relative w-16 shrink-0 text-right text-[11px] text-zinc-400" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `calc(1.5rem + ${t / max} * (100% - 1.5rem))` }}>
              {axisLabel(t, metric)}
            </span>
          ))}
        </div>

        <div className="relative min-w-0 flex-1">
          {/* linhas de grade */}
          <div className="pointer-events-none absolute inset-x-0 top-0 bottom-6" aria-hidden>
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-dashed border-zinc-200" style={{ bottom: `${(t / max) * 100}%` }} />
            ))}
          </div>

          <div className="relative flex h-64 items-end gap-[2px] sm:gap-1" role="list" aria-label="Vendas por dia" onMouseLeave={() => setActive(null)}>
            {days.map((day, i) => {
              const h = (day[metric] / max) * 100;
              const isToday = day.day === report.today;
              return (
                <button
                  key={day.day}
                  type="button"
                  role="listitem"
                  aria-label={`${shortDay(day.day, true)}: ${formatBRL(day.revenueCents)}, ${day.orders} pedidos`}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onClick={() => setActive(i)}
                  className="group flex h-full min-w-0 flex-1 flex-col justify-end"
                >
                  <span className="flex h-[calc(100%-1.5rem)] w-full items-end">
                    <span
                      className={`w-full rounded-t-[3px] transition-opacity ${isToday ? 'bg-brand/50' : 'bg-brand'} ${
                        shown === i ? 'opacity-100' : 'opacity-75 group-hover:opacity-100'
                      } ${day[metric] > 0 ? 'min-h-[2px]' : ''}`}
                      style={{ height: `${h}%` }}
                    />
                  </span>
                  {/* rótulo centrado na barra, pode passar da largura dela */}
                  <span className={`relative h-6 text-[10px] ${shown === i ? 'font-semibold text-zinc-700' : 'text-zinc-400'}`}>
                    {(i % every === 0 || i === days.length - 1) && (
                      <span className="absolute left-1/2 top-1 -translate-x-1/2 whitespace-nowrap">
                        {days.length <= 7 ? shortDay(day.day, true) : shortDay(day.day)}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
