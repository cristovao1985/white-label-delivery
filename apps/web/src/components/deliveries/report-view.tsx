'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { api, formatBRL, parseBRL, type StoreSummary } from '@/lib/api';
import { describePay, type CourierReport } from '@/lib/deliveries';
import { clock } from '@/lib/orders';

type Row = CourierReport['couriers'][number];

// ------------------------------------------------------------------ datas

const TZ = 'America/Sao_Paulo';
const iso = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const shift = (days: number) => iso(new Date(Date.now() + days * 86_400_000));
const br = (d: string) => d.split('-').reverse().join('/');

function presets() {
  const today = iso(new Date());
  const [y, m] = today.split('-').map(Number);
  const firstOfMonth = `${y}-${String(m).padStart(2, '0')}-01`;
  const prevMonth = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  const lastDayPrev = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  const pm = String(prevMonth.m).padStart(2, '0');
  return [
    { label: 'Hoje', from: today, to: today },
    { label: 'Ontem', from: shift(-1), to: shift(-1) },
    { label: 'Últimos 7 dias', from: shift(-6), to: today },
    { label: 'Este mês', from: firstOfMonth, to: today },
    { label: 'Mês passado', from: `${prevMonth.y}-${pm}-01`, to: `${prevMonth.y}-${pm}-${lastDayPrev}` },
  ];
}

// ------------------------------------------------------------------ tela

export function ReportView({ stores }: { stores: StoreSummary[] }) {
  const today = iso(new Date());
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [storeId, setStoreId] = useState('');
  const [report, setReport] = useState<CourierReport | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [paying, setPaying] = useState<Row | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const q = new URLSearchParams({ from, to, ...(storeId ? { storeId } : {}) });
    api<CourierReport>(`/couriers/report?${q}`)
      .then((r) => {
        setReport(r);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [from, to, storeId]);

  useEffect(() => {
    load();
  }, [load]);

  async function undo(id: string, name: string, total: number) {
    if (!confirm(`Estornar o pagamento de ${formatBRL(total)} para ${name}? As entregas voltam a ficar pendentes e o fiado descontado volta a ficar em aberto.`)) return;
    try {
      await api(`/courier-payments/${id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function exportCsv() {
    if (!report) return;
    const money = (c: number) => (c / 100).toFixed(2).replace('.', ',');
    const rows = [['Entregador', 'Data', 'Loja', 'Pedido', 'Cliente', 'Bairro', 'Saída', 'Entregue', 'Taxa cobrada', 'Valor entregador', 'Situação']];
    for (const c of report.couriers) {
      for (const l of c.lines) {
        rows.push([c.courierName, br(l.day), l.storeName, `#${l.number}`, l.customerName, l.deliveryAddress?.neighborhood ?? '', clock(l.departedAt), clock(l.deliveredAt), money(l.deliveryFeeCents), money(l.courierFeeCents), l.paid ? 'Pago' : 'Pendente']);
      }
      if (c.pending.dailyCents) rows.push([c.courierName, '', '', '', `Diárias pendentes (${c.pending.days.length})`, '', '', '', '', money(c.pending.dailyCents), 'Pendente']);
    }
    for (const p of report.payments) {
      rows.push([p.courierName, br(p.paidAt.slice(0, 10)), '', '', `Pagamento ${br(p.periodStart)} a ${br(p.periodEnd)}`, p.notes ?? '', '', '', '', money(p.totalCents), 'Pago']);
    }
    const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `acerto-entregadores-${from}-a-${to}.csv` }).click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {presets().map((p) => (
              <button
                key={p.label}
                onClick={() => {
                  setFrom(p.from);
                  setTo(p.to);
                }}
                className={`rounded-full px-3 py-1 text-sm ${from === p.from && to === p.to ? 'bg-selected text-selected-contrast' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="De">
              <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="Até">
              <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </Field>
            {stores.length > 1 && (
              <Field label="Loja">
                <Select value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                  <option value="">Todas</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Button variant="ghost" onClick={exportCsv} disabled={!report?.couriers.length && !report?.payments.length} className="ml-auto">
              Exportar planilha (CSV)
            </Button>
          </div>
        </div>
      </Card>

      <Alert>{error}</Alert>

      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Entregas no período" value={String(report.totals.deliveries)} />
            <Stat label="Taxas cobradas dos clientes" value={formatBRL(report.totals.customerFeesCents)} />
            <Stat label="Pendente de pagamento" value={formatBRL(report.totals.pendingCents)} strong />
            <Stat label="Pago no período" value={formatBRL(report.totals.paidCents)} />
          </div>

          <Card title="Por entregador">
            <ul className="divide-y divide-zinc-100">
              {report.couriers.map((c) => {
                const key = c.courierId ?? 'none';
                const expanded = open === key;
                return (
                  <li key={key} className="py-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <button onClick={() => setOpen(expanded ? null : key)} className="min-w-44 flex-1 text-left">
                        <div className="font-medium">
                          <span className="mr-1 text-zinc-400">{expanded ? '▾' : '▸'}</span>
                          {c.courierName}
                        </div>
                        <div className="text-xs text-zinc-500">
                          {describePay(c.payType, c.payValue)} · {c.deliveries} entrega(s) em {c.daysWorked} dia(s)
                        </div>
                      </button>
                      <div className="text-right text-sm">
                        {c.pending.totalCents > 0 ? (
                          <>
                            <div className="font-semibold">{formatBRL(c.pending.totalCents)}</div>
                            <div className="text-xs text-zinc-500">
                              pendente · {c.pending.deliveries} entrega(s)
                              {c.pending.days.length ? ` + ${c.pending.days.length} diária(s)` : ''}
                            </div>
                          </>
                        ) : c.courierId ? (
                          <Badge tone="emerald">Tudo pago</Badge>
                        ) : (
                          <span className="text-xs text-zinc-500">sem entregador para pagar</span>
                        )}
                        {c.tabOpenCents > 0 && <div className="text-xs text-amber-800">deve {formatBRL(c.tabOpenCents)} no fiado</div>}
                      </div>
                      {c.courierId && c.pending.totalCents > 0 && <Button onClick={() => setPaying(c)}>Pagar</Button>}
                    </div>
                    {expanded && (
                      <div className="mt-2 overflow-x-auto">
                        <table className="w-full min-w-[520px] text-xs text-zinc-600">
                          <tbody className="divide-y divide-zinc-100">
                            {c.lines.map((l) => (
                              <tr key={l.orderId}>
                                <td className="py-1.5">
                                  {br(l.day).slice(0, 5)} · <span className="font-medium text-zinc-800">#{l.number}</span> {l.customerName}
                                </td>
                                <td>{l.deliveryAddress?.neighborhood}</td>
                                <td>
                                  {clock(l.departedAt)} → {clock(l.deliveredAt)}
                                </td>
                                <td className="text-right">taxa {formatBRL(l.deliveryFeeCents)}</td>
                                <td className="text-right font-medium text-zinc-800">{formatBRL(l.courierFeeCents)}</td>
                                <td className="w-20 text-right">{l.paid ? <Badge tone="emerald">Pago</Badge> : <Badge tone="amber">Pendente</Badge>}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </li>
                );
              })}
              {report.couriers.length === 0 && <li className="py-6 text-center text-sm text-zinc-400">Nenhuma entrega concluída no período.</li>}
            </ul>
            <p className="mt-2 text-xs text-zinc-500">
              Conta só pedidos entregues. Cancelados ou que voltaram para a cozinha não entram. Diária: valor × dias com pelo menos uma entrega, sem repetir dia já pago.
            </p>
          </Card>

          <Card title="Pagamentos registrados">
            <ul className="divide-y divide-zinc-100 text-sm">
              {report.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                  <div className="min-w-44 flex-1">
                    <div className="font-medium">{p.courierName}</div>
                    <div className="text-xs text-zinc-500">
                      {p.periodStart === p.periodEnd ? br(p.periodStart) : `${br(p.periodStart)} a ${br(p.periodEnd)}`} · {p.deliveries} entrega(s)
                      {p.dailyCents ? ` · diárias ${formatBRL(p.dailyCents)}` : ''}
                      {p.adjustmentCents ? ` · ajuste ${p.adjustmentCents > 0 ? '+' : '−'}${formatBRL(Math.abs(p.adjustmentCents))}` : ''}
                      {p.tabDiscountCents ? ` · fiado descontado ${formatBRL(p.tabDiscountCents)}` : ''}
                      {p.notes ? ` · ${p.notes}` : ''}
                    </div>
                    <div className="text-xs text-zinc-400">
                      Pago em {new Date(p.paidAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                      {p.paidByName ? ` por ${p.paidByName}` : ''}
                    </div>
                  </div>
                  <div className="font-semibold">{formatBRL(p.totalCents)}</div>
                  <Button variant="danger" className="py-1" onClick={() => undo(p.id, p.courierName, p.totalCents)}>
                    Estornar
                  </Button>
                </li>
              ))}
              {report.payments.length === 0 && <li className="py-4 text-center text-zinc-400">Nenhum pagamento neste período.</li>}
            </ul>
          </Card>
        </>
      )}

      {paying && (
        <PaymentModal
          row={paying}
          from={from}
          to={to}
          storeId={storeId}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-zinc-200">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-lg ${strong ? 'font-semibold' : ''}`}>{value}</div>
    </div>
  );
}

// ----------------------------------------------------------- registrar pagto

function PaymentModal({
  row,
  from,
  to,
  storeId,
  onClose,
  onPaid,
}: {
  row: Row;
  from: string;
  to: string;
  storeId: string;
  onClose: () => void;
  onPaid: () => void;
}) {
  const [kind, setKind] = useState<'bonus' | 'discount'>('bonus');
  const [adjust, setAdjust] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const adjustmentCents = (adjust ? parseBRL(adjust) : 0) * (kind === 'discount' ? -1 : 1);
  const beforeTab = row.pending.totalCents + adjustmentCents;
  // sugere descontar tudo o que couber no pagamento
  const [tab, setTab] = useState<string | null>(null);
  const tabMax = Math.min(row.tabOpenCents, Math.max(beforeTab, 0));
  const tabCents = tab === null ? tabMax : tab.trim() ? parseBRL(tab) : 0;
  const total = beforeTab - tabCents;

  async function pay() {
    setError('');
    if (tabCents > row.tabOpenCents) return setError(`O fiado em aberto é de ${formatBRL(row.tabOpenCents)}`);
    if (total < 0) return setError('O desconto é maior que o valor a pagar');
    setSaving(true);
    try {
      await api(`/couriers/${row.courierId}/payments`, {
        method: 'POST',
        json: { from, to, ...(storeId ? { storeId } : {}), ...(adjustmentCents ? { adjustmentCents } : {}), ...(tabCents ? { tabDiscountCents: tabCents } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}) },
      });
      onPaid();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Pagar ${row.courierName}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={pay} disabled={saving}>
            {saving ? 'Registrando…' : `Registrar pagamento de ${formatBRL(Math.max(total, 0))}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-zinc-600">
          Período: {from === to ? br(from) : `${br(from)} a ${br(to)}`}. As entregas pagas ficam marcadas e não entram no próximo acerto.
        </p>
        <dl className="flex flex-col gap-1 rounded-xl bg-zinc-50 p-3">
          <Line label={`${row.pending.deliveries} entrega(s) · ${describePay(row.payType, row.payValue)}`} value={formatBRL(row.pending.feesCents)} />
          {row.pending.days.length > 0 && (
            <Line label={`${row.pending.days.length} diária(s): ${row.pending.days.map((d) => br(d).slice(0, 5)).join(', ')}`} value={formatBRL(row.pending.dailyCents)} />
          )}
          {adjustmentCents !== 0 && <Line label={kind === 'bonus' ? 'Bônus' : 'Desconto'} value={`${adjustmentCents > 0 ? '+' : '−'} ${formatBRL(Math.abs(adjustmentCents))}`} />}
          {tabCents > 0 && <Line label="Fiado descontado" value={`− ${formatBRL(tabCents)}`} />}
          <div className="mt-1 flex justify-between border-t border-zinc-200 pt-2 text-base font-semibold">
            <dt>Total a pagar</dt>
            <dd>{formatBRL(Math.max(total, 0))}</dd>
          </div>
        </dl>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ajuste">
            <Select value={kind} onChange={(e) => setKind(e.target.value as 'bonus' | 'discount')}>
              <option value="bonus">Bônus (+)</option>
              <option value="discount">Desconto / adiantamento (−)</option>
            </Select>
          </Field>
          <Field label="Valor do ajuste (R$)">
            <Input inputMode="decimal" value={adjust} onChange={(e) => setAdjust(e.target.value)} placeholder="0,00" />
          </Field>
        </div>
        {row.tabOpenCents > 0 && (
          <Field
            label="Descontar do fiado (R$)"
            hint={`${row.courierName} deve ${formatBRL(row.tabOpenCents)}.${tabCents < row.tabOpenCents ? ` Continua devendo ${formatBRL(row.tabOpenCents - tabCents)}.` : ' A conta fica quitada.'}`}
          >
            <Input inputMode="decimal" value={tab ?? (tabMax ? (tabMax / 100).toFixed(2).replace('.', ',') : '')} onChange={(e) => setTab(e.target.value)} placeholder="0,00" />
          </Field>
        )}
        <Field label="Observação (opcional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder="Ex.: pago via Pix" />
        </Field>
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-zinc-600">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
