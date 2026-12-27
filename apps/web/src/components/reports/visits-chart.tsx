'use client';

import { useState } from 'react';
import { shortDay } from '@/lib/reports';

export interface VisitSeries {
  label: string;
  color: string;
  /** um valor por dia; null = ainda não era contado */
  values: (number | null)[];
}

/** Eixo só com números inteiros: 0, 1, 2, 3, 4 · 0, 5, 10, 15, 20… */
function niceMax(v: number) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  const step = [0.25, 0.5, 1, 2, 2.5].map((m) => m * pow).find((s) => s * 4 >= v && Number.isInteger(s)) ?? Math.ceil(2.5 * pow);
  return step * 4;
}

/** Linha de visitas por dia. Passe o mouse, toque ou use as setas do teclado para ver os números de cada dia. */
export function VisitsChart({ days, series, today }: { days: string[]; series: VisitSeries[]; today: string }) {
  const [active, setActive] = useState<number | null>(null);
  const last = days.length - 1;
  const shown = Math.min(active ?? last, last);
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values.map((v) => v ?? 0))));
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const every = days.length <= 14 ? 1 : Math.ceil(days.length / 8);
  const x = (i: number) => ((i + 0.5) / days.length) * 100;
  const y = (v: number) => 100 - (v / max) * 100;
  const text = (v: number | null) => (v === null ? 'sem contagem' : v.toLocaleString('pt-BR'));

  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setActive(Math.max(0, Math.min(last, Math.floor(((e.clientX - box.left) / box.width) * days.length))));
  };

  return (
    <div className="flex flex-col gap-3">
      {/* dia em destaque: também é a legenda das linhas */}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm" aria-live="polite">
        <span className="font-medium">
          {shortDay(days[shown], true)}
          {days[shown] === today && <span className="ml-1 text-xs font-normal text-zinc-500">(hoje, até agora)</span>}
        </span>
        {series.map((s) => (
          <span key={s.label} className="flex items-baseline gap-1.5">
            <span aria-hidden className="h-0.5 w-4 self-center rounded-full" style={{ background: s.color }} />
            <span className="text-zinc-500">{s.label}</span>
            <strong className={s.values[shown] === null ? 'font-normal text-zinc-500' : 'tabular-nums'}>{text(s.values[shown])}</strong>
          </span>
        ))}
      </div>

      <div className="flex gap-2 pt-2">
        <div className="relative w-10 shrink-0 text-right text-[11px] text-zinc-500" aria-hidden>
          {ticks.map((t) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ bottom: `calc(1.5rem + ${t / max} * (100% - 1.5rem) - 0.5rem)` }}>
              {t.toLocaleString('pt-BR')}
            </span>
          ))}
        </div>

        <div
          className="relative h-56 min-w-0 flex-1 touch-pan-y rounded outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
          tabIndex={0}
          role="img"
          aria-label={`Visitas por dia, de ${shortDay(days[0])} a ${shortDay(days[last])}. Use as setas para percorrer os dias.`}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setActive(null)}
          onKeyDown={(e) => {
            const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
            if (!step) return;
            e.preventDefault();
            setActive(Math.max(0, Math.min(last, shown + step)));
          }}
        >
          <div className="absolute inset-x-0 bottom-6 top-0">
            {ticks.map((t) => (
              <div key={t} className={`absolute inset-x-0 border-t ${t ? 'border-zinc-100' : 'border-zinc-300'}`} style={{ top: `${y(t)}%` }} />
            ))}
            <div className="absolute inset-y-0 w-px bg-zinc-300" style={{ left: `${x(shown)}%` }} />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
              {series.map((s) => (
                <polyline
                  key={s.label}
                  points={s.values.flatMap((v, i) => (v === null ? [] : [`${x(i)},${y(v)}`])).join(' ')}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            {series.map((s) => {
              const v = s.values[shown];
              return (
                v !== null && (
                  <span
                    key={s.label}
                    className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
                    style={{ left: `${x(shown)}%`, top: `${y(v)}%`, background: s.color }}
                  />
                )
              );
            })}
          </div>
          <div className="absolute inset-x-0 bottom-0 h-6 text-[10px] text-zinc-500" aria-hidden>
            {/* conta a partir de hoje para trás: o último dia sempre aparece e nenhum rótulo encosta no outro */}
            {days.map((d, i) => (last - i) % every === 0 && (
              <span key={d} className="absolute top-1.5 -translate-x-1/2 whitespace-nowrap" style={{ left: `${x(i)}%` }}>
                {shortDay(d)}
              </span>
            ))}
          </div>
        </div>
      </div>

      <details className="text-sm">
        <summary className="w-fit cursor-pointer text-xs text-zinc-500 hover:text-zinc-800">Ver os números em tabela</summary>
        <div className="mt-2 max-h-64 overflow-y-auto">
          <table className="w-full max-w-md text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
                <th className="py-1.5 font-medium">Dia</th>
                {series.map((s) => (
                  <th key={s.label} className="py-1.5 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 tabular-nums">
              {days.map((d, i) => ({ d, i })).reverse().map(({ d, i }) => (
                <tr key={d}>
                  <td className="py-1.5">{shortDay(d, true)}</td>
                  {series.map((s) => (
                    <td key={s.label} className={`py-1.5 text-right ${s.values[i] === null ? 'text-zinc-500' : ''}`}>
                      {text(s.values[i])}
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
