'use client';

import { useState } from 'react';

export interface HourSeries {
  label: string;
  color: string;
  /** 24 posições, da 0h às 23h */
  values: number[];
}

const span = (h: number) => `${h}h às ${(h + 1) % 24}h`;

/**
 * Horários do dia, um gráfico embaixo do outro com as mesmas horas: visitas e pedidos têm tamanhos muito
 * diferentes, então cada um usa a própria altura (o maior valor está escrito ao lado).
 */
export function VisitHours({ series, peakLabel = 'horário com mais visitas' }: { series: HourSeries[]; /** o que é o horário mostrado de início: o maior da primeira série */ peakLabel?: string }) {
  const [active, setActive] = useState<number | null>(null);
  const used = Array.from({ length: 24 }, (_, h) => h).filter((h) => series.some((s) => s.values[h] > 0));
  if (!used.length) return <p className="py-6 text-center text-sm text-zinc-500">Nenhum horário contado neste período.</p>;

  const first = Math.max(0, used[0] - 1);
  const hours = Array.from({ length: Math.min(23, used[used.length - 1] + 1) - first + 1 }, (_, i) => first + i);
  const main = series[0].values;
  const top = main.indexOf(Math.max(...main));
  const shown = active ?? top;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm" aria-live="polite">
        <span className="font-medium">
          {span(shown)}
          {active === null && main[top] > 0 && <span className="ml-1 text-xs font-normal text-zinc-500">({peakLabel})</span>}
        </span>
        {series.map((s) => (
          <span key={s.label}>
            <span className="text-zinc-500">{s.label} </span>
            <strong className="tabular-nums">{s.values[shown].toLocaleString('pt-BR')}</strong>
          </span>
        ))}
      </div>

      <div className="flex flex-col gap-4" onMouseLeave={() => setActive(null)}>
        {series.map((s, si) => {
          const max = Math.max(...s.values);
          return (
            <div key={s.label}>
              <p className="mb-1 flex items-center gap-1.5 text-xs text-zinc-500">
                <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />
                {s.label}
                <span className="ml-auto">{max > 0 ? `maior hora: ${max.toLocaleString('pt-BR')}` : 'nenhum no período'}</span>
              </p>
              <div className="flex h-24 items-stretch gap-[2px] border-b border-zinc-300">
                {hours.map((h) => (
                  <button
                    key={h}
                    type="button"
                    // uma parada do teclado por hora: os outros gráficos repetem a mesma hora
                    tabIndex={si === 0 ? 0 : -1}
                    aria-label={`${span(h)}: ${series.map((x) => `${x.label} ${x.values[h]}`).join(', ')}`}
                    onMouseEnter={() => setActive(h)}
                    onFocus={() => setActive(h)}
                    onBlur={() => setActive(null)}
                    onClick={() => setActive(h)}
                    className={`flex min-w-0 flex-1 items-end justify-center outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${active === h ? 'bg-zinc-100' : ''}`}
                  >
                    <span className={`w-full max-w-6 rounded-t ${s.values[h] ? 'min-h-[2px]' : ''}`} style={{ height: `${max ? (s.values[h] / max) * 100 : 0}%`, background: s.color }} />
                  </button>
                ))}
              </div>
            </div>
          );
        })}
        <div className="-mt-3 flex gap-[2px] text-[10px] text-zinc-500" aria-hidden>
          {hours.map((h) => (
            <span key={h} className="min-w-0 flex-1 text-center">
              {hours.length > 14 && h % 2 ? '' : `${h}h`}
            </span>
          ))}
        </div>
      </div>

      <details className="text-sm">
        <summary className="w-fit cursor-pointer text-xs text-zinc-500 hover:text-zinc-800">Ver os horários em tabela</summary>
        <div className="mt-2 max-h-64 overflow-y-auto">
          <table className="w-full max-w-md text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
                <th className="py-1.5 font-medium">Horário</th>
                {series.map((s) => (
                  <th key={s.label} className="py-1.5 pl-2 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 tabular-nums">
              {hours.map((h) => (
                <tr key={h}>
                  <td className="py-1.5">{span(h)}</td>
                  {series.map((s) => (
                    <td key={s.label} className="py-1.5 text-right">
                      {s.values[h].toLocaleString('pt-BR')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
