'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bike, Check, MessageCircle } from '@/components/icons';
import { Alert, Badge, Button, Card, Field, Input, Select } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import { VEHICLE_LABEL, describePay, type Courier, type CourierReport, type CouriersNow, type Route } from '@/lib/deliveries';
import { PAYMENT_LABEL, clock, formatPhone, minutesSince, subscribeOrders } from '@/lib/orders';
import { CourierModal } from './courier-modal';

const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

// ====================================================================== agora

export function NowView({ storeId }: { storeId: string }) {
  const [data, setData] = useState<CouriersNow | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    () =>
      api<CouriersNow>(`/stores/${storeId}/couriers/now`)
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [storeId],
  );

  // atualiza quando qualquer pedido da loja muda (despacho, entregue) e a cada 30 s
  useEffect(() => {
    load();
    const t = setInterval(() => {
      setNow(Date.now());
      load();
    }, 30_000);
    const unsubscribe = subscribeOrders(storeId, { onEvent: () => load(), onStatus: () => {} });
    return () => {
      clearInterval(t);
      unsubscribe();
    };
  }, [storeId, load]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <p className="text-zinc-500">Carregando…</p>;
  if (!data.couriers.length && !data.unassignedRoutes.length) {
    return <p className="rounded-xl border border-dashed border-zinc-300 bg-white p-8 text-center text-zinc-500">Nenhum entregador ativo nesta loja. Cadastre na aba Cadastro.</p>;
  }

  const onRoute = data.couriers.filter((c) => c.status === 'on_route');
  const free = data.couriers.filter((c) => c.status === 'available');

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3 text-sm">
        <Badge tone="emerald">{free.length} livre(s)</Badge>
        <Badge tone="amber">{onRoute.length} em rota</Badge>
        <Badge>{data.couriers.reduce((n, c) => n + c.today.deliveries, 0)} entrega(s) hoje</Badge>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        {[...onRoute, ...free].map((c) => {
          const phone = c.phone.replace(/\D/g, '');
          return (
            <Card key={c.id}>
              <div className="flex flex-col gap-3">
                <header className="flex flex-wrap items-center gap-2">
                  <Bike aria-hidden strokeWidth={1.75} className="h-5 w-5 text-zinc-700" />
                  <h3 className="font-semibold">{c.name}</h3>
                  <span className="text-xs text-zinc-500">{VEHICLE_LABEL[c.vehicle]}</span>
                  <Badge tone={c.status === 'on_route' ? 'amber' : 'emerald'}>
                    {c.status === 'on_route' ? `Em rota há ${minutesSince(c.routes[0].departedAt, now)} min` : 'Livre'}
                  </Badge>
                  <a
                    href={`https://wa.me/55${phone}`}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-auto flex items-center gap-1 text-sm text-zinc-600 hover:underline"
                  >
                    <MessageCircle aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                    {formatPhone(c.phone)}
                  </a>
                </header>
                {c.routes.map((r) => (
                  <RouteStops key={r.deliveryId} route={r} />
                ))}
                <footer className="text-xs text-zinc-500">
                  Hoje: {c.today.deliveries} entrega(s) · {formatBRL(c.today.feeCents)} a receber
                  {c.payType === 'daily' && ' + diária'}
                </footer>
              </div>
            </Card>
          );
        })}
      </div>
      {data.unassignedRoutes.length > 0 && (
        <Card title="Saíram sem entregador definido">
          <div className="flex flex-col gap-3">
            {data.unassignedRoutes.map((r) => (
              <RouteStops key={r.deliveryId} route={r} />
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function RouteStops({ route }: { route: Route }) {
  return (
    <ol className="flex flex-col divide-y divide-zinc-100 rounded-xl bg-zinc-50 text-sm">
      {route.orders.map((s) => (
        <li key={s.orderId} className="flex items-center gap-3 px-3 py-2">
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${s.deliveredAt ? 'bg-zinc-800 text-white' : 'bg-white text-zinc-700 ring-1 ring-zinc-300'}`}>
            {s.deliveredAt ? <Check aria-hidden strokeWidth={2.5} className="h-3.5 w-3.5" /> : s.stopSequence}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate">
              <span className="font-medium">#{s.number}</span> {s.customerName}
            </div>
            <div className="truncate text-xs text-zinc-500">
              {s.deliveryAddress ? `${s.deliveryAddress.neighborhood} · ${s.deliveryAddress.street}, ${s.deliveryAddress.number}` : ''}
            </div>
            <div className="text-xs text-zinc-600">
              {s.isPaid ? 'Já pago' : `Cobrar no ${s.paymentMethod ? PAYMENT_LABEL[s.paymentMethod as keyof typeof PAYMENT_LABEL].toLowerCase() : 'local'}`}
              {!s.isPaid && s.changeForCents ? ` · levar troco de ${formatBRL(s.changeForCents - s.totalCents)}` : ''}
            </div>
          </div>
          <div className="shrink-0 text-right text-sm font-medium">{formatBRL(s.totalCents)}</div>
        </li>
      ))}
    </ol>
  );
}

// ===================================================================== acerto

export function ReportView({ stores }: { stores: StoreSummary[] }) {
  const [from, setFrom] = useState(todayISO);
  const [to, setTo] = useState(todayISO);
  const [storeId, setStoreId] = useState('');
  const [report, setReport] = useState<CourierReport | null>(null);
  const [open, setOpen] = useState<string | null>(null);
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

  function exportCsv() {
    if (!report) return;
    const rows = [['Entregador', 'Data', 'Loja', 'Pedido', 'Cliente', 'Bairro', 'Saída', 'Entregue', 'Taxa cobrada', 'Valor entregador']];
    for (const c of report.couriers) {
      for (const l of c.lines) {
        rows.push([
          c.courierName,
          l.day,
          l.storeName,
          `#${l.number}`,
          l.customerName,
          l.deliveryAddress?.neighborhood ?? '',
          clock(l.departedAt),
          clock(l.deliveredAt),
          (l.deliveryFeeCents / 100).toFixed(2).replace('.', ','),
          (l.courierFeeCents / 100).toFixed(2).replace('.', ','),
        ]);
      }
      if (c.payType === 'daily') rows.push([c.courierName, '', '', '', `Diárias (${c.daysWorked})`, '', '', '', '', ((c.payValue ?? 0) * c.daysWorked / 100).toFixed(2).replace('.', ',')]);
    }
    const csv = '﻿' + rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `acerto-entregadores-${from}-a-${to}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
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
          <Button variant="ghost" onClick={exportCsv} disabled={!report?.couriers.length} className="ml-auto">
            Exportar planilha (CSV)
          </Button>
        </div>
      </Card>
      <Alert>{error}</Alert>
      {report && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Entregas" value={String(report.totals.deliveries)} />
            <Stat label="Taxas cobradas" value={formatBRL(report.totals.customerFeesCents)} />
            <Stat label="A pagar aos entregadores" value={formatBRL(report.totals.toPayCents)} strong />
          </div>
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead className="text-left text-zinc-500">
                  <tr>
                    <th className="py-2 font-medium">Entregador</th>
                    <th className="font-medium">Regra</th>
                    <th className="text-right font-medium">Entregas</th>
                    <th className="text-right font-medium">Dias</th>
                    <th className="text-right font-medium">Taxas</th>
                    <th className="text-right font-medium">A pagar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {report.couriers.map((c) => {
                    const key = c.courierId ?? 'none';
                    return (
                      <FragmentRows key={key}>
                        <tr className="cursor-pointer hover:bg-zinc-50" onClick={() => setOpen(open === key ? null : key)}>
                          <td className="py-2 font-medium">
                            {open === key ? '▾' : '▸'} {c.courierName}
                          </td>
                          <td className="text-zinc-600">{describePay(c.payType, c.payValue)}</td>
                          <td className="text-right">{c.deliveries}</td>
                          <td className="text-right">{c.daysWorked}</td>
                          <td className="text-right">{formatBRL(c.customerFeesCents)}</td>
                          <td className="text-right font-semibold">{formatBRL(c.toPayCents)}</td>
                        </tr>
                        {open === key &&
                          c.lines.map((l) => (
                            <tr key={l.orderId} className="bg-zinc-50 text-xs text-zinc-600">
                              <td className="py-1.5 pl-5">
                                {l.day.split('-').reverse().slice(0, 2).join('/')} · #{l.number} {l.customerName}
                              </td>
                              <td>{l.deliveryAddress?.neighborhood}</td>
                              <td className="text-right" colSpan={2}>
                                {clock(l.departedAt)} → {clock(l.deliveredAt)}
                              </td>
                              <td className="text-right">{formatBRL(l.deliveryFeeCents)}</td>
                              <td className="text-right">{formatBRL(l.courierFeeCents)}</td>
                            </tr>
                          ))}
                      </FragmentRows>
                    );
                  })}
                  {report.couriers.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-zinc-400">
                        Nenhuma entrega concluída no período.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-zinc-500">
              Conta só pedidos entregues. Pedidos cancelados ou que voltaram para a cozinha não entram. Diária: valor × dias com pelo menos uma entrega.
            </p>
          </Card>
        </>
      )}
    </div>
  );
}

function FragmentRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-zinc-200">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-lg ${strong ? 'font-semibold' : ''}`}>{value}</div>
    </div>
  );
}

// =================================================================== cadastro

export function ListView({ stores }: { stores: StoreSummary[] }) {
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [editing, setEditing] = useState<Courier | 'new' | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      api<Courier[]>('/couriers')
        .then(setCouriers)
        .catch((e) => setError(e.message)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const storeName = (id: string) => stores.find((s) => s.id === id)?.name ?? '';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Button onClick={() => setEditing('new')}>+ Novo entregador</Button>
      </div>
      <Alert>{error}</Alert>
      <Card>
        <ul className="divide-y divide-zinc-100">
          {couriers?.map((c) => (
            <li key={c.id} className={`flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm ${c.isActive ? '' : 'text-zinc-400'}`}>
              <div className="min-w-40 flex-1">
                <div className="font-medium">{c.name}</div>
                <div className="text-xs text-zinc-500">
                  {formatPhone(c.phone)} · {VEHICLE_LABEL[c.vehicle]}
                  {c.vehiclePlate ? ` ${c.vehiclePlate}` : ''}
                </div>
              </div>
              <div className="text-zinc-600">{describePay(c.payType, c.payValue)}</div>
              {stores.length > 1 && <div className="text-xs text-zinc-500">{c.storeIds.length ? c.storeIds.map(storeName).join(', ') : 'Todas as lojas'}</div>}
              {!c.isActive && <Badge>Inativo</Badge>}
              <Button variant="ghost" className="py-1" onClick={() => setEditing(c)}>
                Editar
              </Button>
            </li>
          ))}
          {couriers?.length === 0 && <li className="py-6 text-center text-zinc-400">Nenhum entregador cadastrado.</li>}
        </ul>
      </Card>
      {editing && (
        <CourierModal
          courier={editing === 'new' ? undefined : editing}
          stores={stores}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}
