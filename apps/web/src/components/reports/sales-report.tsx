'use client';

import { useEffect, useState } from 'react';
import { DateRange } from '@/components/date-range';
import { Alert, Card, Select } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import { TYPE_LABEL, channelLabel } from '@/lib/orders';
import { addDays, change, shortDay, type SalesMetrics, type SalesReport } from '@/lib/reports';
import { SalesChart, type ChartMetric } from './sales-chart';
import { PeakSection } from './peak-charts';
import { StaffSection } from './staff-section';
import { ReviewsSection } from './reviews-section';
import { VisitsSection } from './visits-section';

const PERIODS = [
  { id: '7', label: '7 dias', days: 7 },
  { id: '30', label: '30 dias', days: 30 },
  { id: '90', label: '90 dias', days: 90 },
  { id: 'mes', label: 'Este mês', days: 0 },
  { id: 'periodo', label: 'Período', days: 0 },
] as const;
type PeriodId = (typeof PERIODS)[number]['id'];

/** Variação em relação ao período anterior: "+12%" verde, "-5%" vermelho. */
function Delta({ now, before, invert }: { now: number; before: number; invert?: boolean }) {
  const pct = change(now, before);
  if (pct === null) return <span className="text-xs text-zinc-400">sem base de comparação</span>;
  const good = invert ? pct <= 0 : pct >= 0;
  return (
    <span className={`text-xs font-medium ${pct === 0 ? 'text-zinc-500' : good ? 'text-emerald-700' : 'text-red-600'}`}>
      {pct > 0 ? '+' : ''}
      {pct}% <span className="font-normal text-zinc-500">vs. anterior</span>
    </span>
  );
}

function Breakdown<T extends SalesMetrics>({ title, rows, label, total }: { title: string; rows: T[]; label: (r: T) => string; total: number }) {
  const list = rows.filter((r) => r.orders > 0);
  return (
    <Card title={title}>
      {list.length === 0 ? (
        <p className="text-sm text-zinc-500">Nenhum pedido no período.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((r) => {
            const share = total ? (r.revenueCents / total) * 100 : 0;
            return (
              <li key={label(r)} className="text-sm">
                <div className="mb-1 flex items-baseline gap-2">
                  <span className="whitespace-nowrap font-medium">{label(r)}</span>
                  <span className="whitespace-nowrap text-xs text-zinc-500">{r.orders} pedido(s)</span>
                  <span className="ml-auto whitespace-nowrap tabular-nums">{formatBRL(r.revenueCents)}</span>
                  <span className="w-10 text-right text-xs tabular-nums text-zinc-500">{Math.round(share)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-100">
                  <div className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function SalesReportView({ stores, initialStoreId }: { stores: StoreSummary[]; initialStoreId: string }) {
  const [storeId, setStoreId] = useState(initialStoreId);
  const [period, setPeriod] = useState<PeriodId>('7');
  const [metric, setMetric] = useState<ChartMetric>('revenueCents');
  const [report, setReport] = useState<SalesReport | null>(null);
  const [error, setError] = useState('');
  /** período escolhido à mão (De/Até) */
  const [custom, setCustom] = useState<[string, string] | null>(null);
  const [today, setToday] = useState('');

  useEffect(() => {
    let alive = true;
    const p = PERIODS.find((x) => x.id === period)!;
    // "hoje" é o dia de operação da loja (fuso e virada de dia dela), por isso vem da API
    const query = (today: string) =>
      p.id === 'periodo' && custom
        ? `?from=${custom[0]}&to=${custom[1]}`
        : p.id === 'mes' || p.id === 'periodo'
          ? `?from=${today.slice(0, 8)}01&to=${today}`
          : `?from=${addDays(today, -(p.days - 1))}&to=${today}`;
    api<{ day: string }>(`/stores/${storeId}/reports/today`)
      .then((t) => {
        if (alive) setToday(t.day);
        return api<SalesReport>(`/stores/${storeId}/reports/sales${query(t.day)}`);
      })
      .then((r) => {
        if (!alive) return;
        setReport(r);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [storeId, period, custom]);

  const t = report?.totals;
  const prev = report?.previous;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Relatórios</h1>
        {stores.length > 1 && (
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-48" aria-label="Loja">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
        <div className="flex gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200 md:ml-auto">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPeriod(p.id)}
              className={`rounded-full px-3 py-1 text-sm ${period === p.id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </header>

      {period === 'periodo' && report && (
        <div className="-mt-1 flex md:justify-end">
          <DateRange
            key={`${report.from}-${report.to}`}
            from={custom?.[0] ?? report.from}
            to={custom?.[1] ?? report.to}
            max={today || undefined}
            onApply={(a, b) => setCustom([a, b])}
          />
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      {!report && !error && <p className="text-zinc-500">Carregando…</p>}

      {report && t && prev && (
        <>
          <p className="-mt-2 text-sm text-zinc-500">
            {shortDay(report.from)} a {shortDay(report.to)} · comparado com {shortDay(prev.from)} a {shortDay(prev.to)}
            {report.cutoffMinutes > 0 && (
              <>
                {' '}
                · o dia vira às {String(Math.floor(report.cutoffMinutes / 60)).padStart(2, '0')}:{String(report.cutoffMinutes % 60).padStart(2, '0')}
                , quando a loja fecha
              </>
            )}
          </p>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Faturamento', value: formatBRL(t.revenueCents), delta: <Delta now={t.revenueCents} before={prev.revenueCents} /> },
              { label: 'Pedidos', value: String(t.orders), delta: <Delta now={t.orders} before={prev.orders} /> },
              { label: 'Ticket médio', value: formatBRL(t.avgTicketCents), delta: <Delta now={t.avgTicketCents} before={prev.avgTicketCents} /> },
              { label: 'Cancelados', value: String(t.cancelled), delta: <Delta now={t.cancelled} before={prev.cancelled} invert /> },
            ].map((k) => (
              <div key={k.label} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
                <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{k.label}</p>
                <p className="text-2xl font-semibold tabular-nums">{k.value}</p>
                {k.delta}
              </div>
            ))}
          </div>

          <Card
            title="Evolução por dia"
            actions={
              <div className="flex gap-1 text-sm">
                {(
                  [
                    ['revenueCents', 'Faturamento'],
                    ['orders', 'Pedidos'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    onClick={() => setMetric(m)}
                    className={`rounded-full px-3 py-1 ${metric === m ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          >
            {t.orders === 0 && t.cancelled === 0 ? (
              <p className="py-10 text-center text-sm text-zinc-500">Nenhum pedido neste período.</p>
            ) : (
              <SalesChart report={report} metric={metric} />
            )}
          </Card>

          <VisitsSection storeId={storeId} from={report.from} to={report.to} />

          <div className="grid gap-4 lg:grid-cols-2">
            <Breakdown title="Por origem" rows={report.byChannel} label={(r) => channelLabel(r)} total={t.revenueCents} />
            <Breakdown title="Por tipo" rows={report.byType} label={(r) => TYPE_LABEL[r.type]} total={t.revenueCents} />
          </div>
          <PeakSection report={report} />
          <StaffSection storeId={storeId} from={report.from} to={report.to} />
          <ReviewsSection storeId={storeId} from={report.from} to={report.to} />

          <p className="text-xs text-zinc-500">
            Faturamento soma os pedidos em andamento e concluídos, com taxa de entrega. Pedidos cancelados ficam de fora e aparecem à parte.
          </p>
        </>
      )}
    </div>
  );
}
