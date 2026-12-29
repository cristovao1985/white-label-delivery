'use client';

import { useEffect, useState } from 'react';
import { DateRange, localToday } from '@/components/date-range';
import { Printer } from 'lucide-react';
import { Alert, Button, Card, Modal } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import { when, type CashDetail, type CashList } from '@/lib/cash';
import { PAYMENT_LABEL } from '@/lib/orders';
import { addDays, shortDay } from '@/lib/reports';
import { ChangeText } from '@/components/orders/correct-order';
import { MovementList, Split, SummaryView, channelName } from './cash-view';
import { printCash } from './print-cash';

const PRESETS = [
  { id: 'hoje', label: 'Hoje' },
  { id: '7', label: '7 dias' },
  { id: '30', label: '30 dias' },
  { id: 'mes', label: 'Este mês' },
  { id: 'periodo', label: 'Período' },
] as const;
type Preset = (typeof PRESETS)[number]['id'];

function rangeOf(p: Preset, today: string): [string, string] {
  if (p === 'hoje') return [today, today];
  if (p === '7') return [addDays(today, -6), today];
  if (p === '30') return [addDays(today, -29), today];
  return [`${today.slice(0, 8)}01`, today];
}

const paymentLabel = (p: string | null) => (p ? (PAYMENT_LABEL[p as keyof typeof PAYMENT_LABEL] ?? p) : 'Sem forma de pagamento');

function Diff({ cents }: { cents: number | null }) {
  if (cents == null) return <span className="text-xs text-emerald-700">aberto</span>;
  if (cents === 0) return <span className="text-xs text-emerald-700">bateu</span>;
  return <span className={`text-xs font-medium ${cents > 0 ? 'text-sky-700' : 'text-red-600'}`}>{cents > 0 ? `sobrou ${formatBRL(cents)}` : `faltou ${formatBRL(-cents)}`}</span>;
}

/** Consulta de caixas por período (gerente e dono). */
export function CashHistory({ storeId, storeName }: { storeId: string; storeName: string }) {
  const today = localToday();
  const [preset, setPreset] = useState<Preset>('7');
  const [range, setRange] = useState<[string, string]>(() => rangeOf('7', today));
  const [data, setData] = useState<CashList | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<CashList>(`/stores/${storeId}/cash/registers?from=${range[0]}&to=${range[1]}`)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [storeId, range]);

  function pick(p: Preset) {
    setPreset(p);
    if (p !== 'periodo') setRange(rangeOf(p, today));
  }

  const t = data?.totals;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => pick(p.id)}
              className={`rounded-full px-3 py-1 text-sm ${preset === p.id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {preset === 'periodo' && <DateRange from={range[0]} to={range[1]} max={today} onApply={(a, b) => setRange([a, b])} />}
      </div>

      {error && <Alert>{error}</Alert>}
      {!data && !error && <p className="text-zinc-500">Carregando…</p>}

      {data && t && (
        <>
          <p className="-mt-1 text-sm text-zinc-500">
            {data.from === data.to ? shortDay(data.from) : `${shortDay(data.from)} a ${shortDay(data.to)}`} · {t.registers} caixa(s)
          </p>
          {t.registers > 0 && (
            <Card title="Total do período">
              <div className="flex flex-col gap-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Box label="Faturamento" value={formatBRL(t.salesCents)} hint={`${t.orders} pedido(s), sem cancelados`} />
                  <Box label="Sangrias" value={formatBRL(t.withdrawalsCents)} />
                  <Box label="Reforços" value={formatBRL(t.depositsCents)} />
                  <Box
                    label="Diferenças na gaveta"
                    value={formatBRL(data.registers.reduce((n, r) => n + (r.differenceCents ?? 0), 0))}
                    hint="soma de sobras e faltas"
                  />
                  {!!t.tabReceivedCents && <Box label="Fiado recebido" value={formatBRL(t.tabReceivedCents)} hint="de vendas de qualquer dia" />}
                </div>
                <div className="grid gap-6 md:grid-cols-2">
                  <Split
                    label="Por forma de pagamento"
                    total={t.salesCents}
                    rows={t.byPayment.map((p) => ({ key: p.paymentMethod ?? 'none', label: paymentLabel(p.paymentMethod), orders: p.orders, totalCents: p.totalCents }))}
                  />
                  <Split
                    label="Por plataforma"
                    total={t.salesCents}
                    rows={t.byChannel.map((c) => ({ key: c.channel, label: channelName(c.channel), orders: c.orders, totalCents: c.totalCents }))}
                  />
                </div>
              </div>
            </Card>
          )}

          <Card title="Caixas">
            {data.registers.length === 0 ? (
              <p className="text-sm text-zinc-500">Nenhum caixa aberto no período.</p>
            ) : (
              <div className="-mx-2 overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-zinc-500">
                      <th className="px-2 py-1 font-medium">Abertura</th>
                      <th className="px-2 py-1 font-medium">Fechamento</th>
                      <th className="px-2 py-1 text-right font-medium">Faturamento</th>
                      <th className="px-2 py-1 text-right font-medium">Sangrias</th>
                      <th className="px-2 py-1 text-right font-medium">Gaveta</th>
                      <th className="px-2 py-1 font-medium" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.registers.map((r) => (
                      <tr key={r.id} onClick={() => setOpen(r.id)} className="cursor-pointer hover:bg-zinc-50">
                        <td className="px-2 py-2">
                          {when(r.openedAt)}
                          <span className="block text-xs text-zinc-500">{r.openedByName ?? '—'}</span>
                        </td>
                        <td className="px-2 py-2">
                          {r.closedAt ? when(r.closedAt) : <span className="text-emerald-700">aberto</span>}
                          <span className="block text-xs text-zinc-500">{r.closedByName ?? ''}</span>
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {formatBRL(r.summary.salesCents)}
                          <span className="block text-xs text-zinc-500">{r.summary.orders} pedido(s)</span>
                          {r.atClosing && <span className="block text-xs text-amber-800">recalculado</span>}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatBRL(r.summary.withdrawalsCents)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">
                          {r.countedCashCents != null ? formatBRL(r.countedCashCents) : formatBRL(r.summary.expectedCashCents)}
                          <span className="block">
                            <Diff cents={r.differenceCents} />
                          </span>
                        </td>
                        <td className="px-2 py-2 text-right text-xs text-brand">ver</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {open && <DetailModal storeId={storeId} storeName={storeName} id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Box({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-white p-3 ring-1 ring-zinc-200">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-zinc-400">{hint}</p>}
    </div>
  );
}

function DetailModal({ storeId, storeName, id, onClose }: { storeId: string; storeName: string; id: string; onClose: () => void }) {
  const [d, setD] = useState<CashDetail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<CashDetail>(`/stores/${storeId}/cash/registers/${id}`)
      .then(setD)
      .catch((e) => setError(e.message));
  }, [storeId, id]);
  const r = d?.register;
  return (
    <Modal
      title={r ? `Caixa de ${when(r.openedAt)}` : 'Caixa'}
      onClose={onClose}
      wide
      footer={
        d && r ? (
          <Button variant="ghost" onClick={() => printCash(storeName, r, d.summary, d.movements, d.atClosing)}>
            <Printer aria-hidden className="h-4 w-4" strokeWidth={1.75} />
            Imprimir
          </Button>
        ) : undefined
      }
    >
      {error && <Alert>{error}</Alert>}
      {!d && !error && <p className="text-zinc-500">Carregando…</p>}
      {d && r && (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-zinc-600">
            Aberto {when(r.openedAt)}
            {r.openedByName ? ` por ${r.openedByName}` : ''}
            {r.closedAt ? ` · fechado ${when(r.closedAt)}${r.closedByName ? ` por ${r.closedByName}` : ''}` : ' · ainda aberto'}
            {r.openingNotes ? ` · abertura: ${r.openingNotes}` : ''}
            {r.closingNotes ? ` · fechamento: ${r.closingNotes}` : ''}
          </p>
          {d.atClosing && (
            <section className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
              <p>
                <strong>Caixa recalculado:</strong> pedidos dele mudaram depois do fechamento. Na hora de fechar, o faturamento era {formatBRL(d.atClosing.salesCents)} e o
                esperado na gaveta, {formatBRL(d.atClosing.expectedCashCents)}.
              </p>
              <ul className="mt-2 flex flex-col gap-1.5 text-xs">
                {d.changes.map((c) => (
                  <li key={c.id}>
                    <strong>#{c.number}</strong> <ChangeText change={c} />
                    <span className="block text-amber-900">
                      {when(c.createdAt)} · {c.changedByName ?? 'sistema'}
                      {c.reason && ` · ${c.reason}`}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <SummaryView s={d.summary} counted={r.countedCashCents} movements={d.movements} />
          <div>
            <h3 className="mb-1 text-sm font-semibold text-zinc-700">Sangrias e reforços</h3>
            <MovementList list={d.movements} />
          </div>
        </div>
      )}
    </Modal>
  );
}
