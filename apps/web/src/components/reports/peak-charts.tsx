'use client';

import { useState } from 'react';
import { Card } from '@/components/ui';
import { formatBRL } from '@/lib/api';
import { WEEKDAYS, type SalesReport } from '@/lib/reports';
import { weightLabel } from '@/lib/weight';

const hh = (h: number) => `${String(h).padStart(2, '0')}h`;

/** Janela de 2 horas seguidas com mais pedidos (ex.: 19h–21h). */
function peakWindow(byHour: SalesReport['byHour']) {
  let best = -1;
  let at = 0;
  for (let h = 0; h < 24; h++) {
    const n = byHour[h].orders + byHour[(h + 1) % 24].orders;
    if (n > best) [best, at] = [n, h];
  }
  return best > 0 ? { from: at, to: (at + 2) % 24, orders: best } : null;
}

/** Pedidos por hora do dia: mostra só das primeiras às últimas horas com pedido. */
export function HourChart({ report }: { report: SalesReport }) {
  const [active, setActive] = useState<number | null>(null);
  const withOrders = report.byHour.filter((h) => h.orders > 0);
  if (!withOrders.length) return <p className="py-6 text-center text-sm text-zinc-500">Nenhum pedido no período.</p>;

  const first = Math.max(0, withOrders[0].hour - 1);
  const last = Math.min(23, withOrders[withOrders.length - 1].hour + 1);
  const hours = report.byHour.slice(first, last + 1);
  const max = Math.max(...hours.map((h) => h.orders));
  const peak = peakWindow(report.byHour);
  const total = withOrders.reduce((n, h) => n + h.orders, 0);
  const shown = active !== null ? report.byHour[active] : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        {shown ? (
          <>
            <strong>
              {hh(shown.hour)}–{hh((shown.hour + 1) % 24)}
            </strong>
            : {shown.orders} pedido(s) · {formatBRL(shown.revenueCents)} · {total ? Math.round((shown.orders / total) * 100) : 0}% do período
          </>
        ) : peak ? (
          <>
            Pico entre <strong>{hh(peak.from)}</strong> e <strong>{hh(peak.to)}</strong>: {Math.round((peak.orders / total) * 100)}% dos pedidos do período.
          </>
        ) : null}
      </p>
      <div className="flex h-40 items-end gap-[2px] sm:gap-1" onMouseLeave={() => setActive(null)}>
        {hours.map((h) => {
          const inPeak = peak && (h.hour === peak.from || h.hour === (peak.from + 1) % 24);
          return (
            <button
              key={h.hour}
              type="button"
              aria-label={`${hh(h.hour)}: ${h.orders} pedidos`}
              onMouseEnter={() => setActive(h.hour)}
              onFocus={() => setActive(h.hour)}
              onClick={() => setActive(h.hour)}
              className="flex h-full min-w-0 flex-1 flex-col justify-end"
            >
              <span className="flex h-[calc(100%-1.25rem)] w-full items-end">
                <span
                  className={`w-full rounded-t-[3px] ${inPeak ? 'bg-brand' : 'bg-brand/40'} ${active === h.hour ? 'opacity-100 ring-2 ring-brand/30' : ''} ${
                    h.orders ? 'min-h-[2px]' : ''
                  }`}
                  style={{ height: `${max ? (h.orders / max) * 100 : 0}%` }}
                />
              </span>
              <span className={`h-5 pt-1 text-center text-[10px] ${active === h.hour ? 'font-semibold text-zinc-700' : 'text-zinc-400'}`}>
                {hours.length > 14 && h.hour % 2 ? '' : h.hour}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Média de pedidos e faturamento por dia da semana (só faz sentido com 2+ semanas, mas mostra sempre). */
export function WeekdayList({ report }: { report: SalesReport }) {
  // segunda a domingo, como no comércio
  const order = [1, 2, 3, 4, 5, 6, 0].map((w) => report.byWeekday[w]);
  const avg = (n: number, days: number) => (days ? n / days : 0);
  const max = Math.max(...order.map((d) => avg(d.revenueCents, d.days)));
  const best = order.reduce((a, b) => (avg(b.revenueCents, b.days) > avg(a.revenueCents, a.days) ? b : a));
  return (
    <ul className="flex flex-col gap-2">
      {order.map((d) => {
        const rev = avg(d.revenueCents, d.days);
        return (
          <li key={d.weekday} className="text-sm">
            <div className="mb-1 flex items-baseline gap-2">
              <span className={`flex-1 ${d === best && rev > 0 ? 'font-semibold' : 'text-zinc-600'}`}>{WEEKDAYS[d.weekday]}</span>
              <span className="whitespace-nowrap text-xs tabular-nums text-zinc-500">
                {avg(d.orders, d.days).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} pedidos
              </span>
              <span className="whitespace-nowrap tabular-nums">{formatBRL(Math.round(rev))}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
              <div className={`h-full rounded-full ${d === best && rev > 0 ? 'bg-brand' : 'bg-brand/40'}`} style={{ width: `${max ? (rev / max) * 100 : 0}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Ranking simples com barra proporcional. */
export function RankList({
  rows,
  unit,
  extra,
}: {
  rows: { name: string; quantity: number; soldByWeight?: boolean; rank?: number }[];
  unit: string;
  extra?: (i: number) => string;
}) {
  if (!rows.length) return <p className="text-sm text-zinc-500">Nada vendido no período.</p>;
  // a barra segue a ordem (vezes pedido); o fracionado mostra o peso vendido
  const size = (r: (typeof rows)[number]) => r.rank ?? r.quantity;
  const max = Math.max(...rows.map(size));
  return (
    <ol className="flex flex-col gap-2.5">
      {rows.map((r, i) => (
        <li key={r.name} className="text-sm">
          <div className="mb-1 flex items-baseline gap-2">
            <span className="w-5 shrink-0 text-xs text-zinc-400">{i + 1}.</span>
            <span className="min-w-0 flex-1 font-medium">{r.name}</span>
            <span className="whitespace-nowrap tabular-nums">
              {r.soldByWeight ? weightLabel(r.quantity) : `${r.quantity} ${unit}`}
            </span>
          </div>
          <div className="ml-7 h-1.5 overflow-hidden rounded-full bg-zinc-100">
            <div className="h-full rounded-full bg-brand" style={{ width: `${(size(r) / max) * 100}%` }} />
          </div>
          {extra && <p className="ml-7 mt-0.5 text-xs tabular-nums text-zinc-500">{extra(i)}</p>}
        </li>
      ))}
    </ol>
  );
}

/** Bloco da 2ª etapa: horários de pico, dias da semana e mais vendidos. */
export function PeakSection({ report }: { report: SalesReport }) {
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <Card title="Horários de pico">
            <HourChart report={report} />
          </Card>
        </div>
        <div className="lg:col-span-2">
          <Card title="Média por dia da semana">
            <WeekdayList report={report} />
          </Card>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Mais vendidos">
          <RankList rows={report.topItems} unit="un." extra={(i) => formatBRL(report.topItems[i].revenueCents)} />
        </Card>
        {report.topFlavors.length > 0 && (
          <Card title="Sabores mais pedidos">
            <RankList rows={report.topFlavors} unit="vez(es)" />
            <p className="mt-3 text-xs text-zinc-500">Pizza meio a meio conta para os dois sabores.</p>
          </Card>
        )}
      </div>
    </>
  );
}
