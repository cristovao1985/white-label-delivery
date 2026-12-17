'use client';

import { Download, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DateRange, localToday } from '@/components/date-range';
import { Alert, Button, Select } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import { downloadCsv } from '@/lib/menu-sheet';
import { CHANNEL, PAYMENT_LABEL, STATUS_LABEL, TYPE_LABEL, channelLabel, formatPhone, type HistoryOrder, type OrderHistory } from '@/lib/orders';
import { useCan } from '@/lib/permissions';
import { addDays, shortDay } from '@/lib/reports';
import { ChannelIcon } from './channel-icon';
import { OrderDetailModal } from './order-detail';

const PRESETS = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'ontem', label: 'Ontem' },
  { id: '7', label: '7 dias' },
  { id: '30', label: '30 dias' },
  { id: 'mes', label: 'Este mês' },
  { id: 'periodo', label: 'Período' },
] as const;
type Preset = (typeof PRESETS)[number]['id'];

function rangeOf(p: Preset, today: string): [string, string] {
  if (p === 'ontem') return [addDays(today, -1), addDays(today, -1)];
  if (p === '7') return [addDays(today, -6), today];
  if (p === '30') return [addDays(today, -29), today];
  if (p === 'mes') return [`${today.slice(0, 8)}01`, today];
  return [today, today];
}

const TAG: Record<HistoryOrder['status'], string> = {
  placed: 'bg-blue-100 text-blue-900',
  preparing: 'bg-amber-100 text-amber-900',
  dispatch: 'bg-violet-100 text-violet-900',
  completed: 'bg-emerald-100 text-emerald-900',
  cancelled: 'bg-red-100 text-red-800',
};

const NO_FILTER = { status: '', channel: '', type: '', payment: '' };

const hour = (iso: string) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const payment = (o: HistoryOrder) => (o.paymentMethod ? PAYMENT_LABEL[o.paymentMethod] : 'Sem forma');

/** Histórico de pedidos por período: busca, filtros, correção e planilha. */
export function OrderHistoryView({ stores, initialStoreId }: { stores: StoreSummary[]; initialStoreId: string }) {
  const can = useCan();
  const manager = can('cash.manage');
  const [storeId, setStoreId] = useState(initialStoreId);
  const [preset, setPreset] = useState<Preset>('hoje');
  /** vazio = hoje, pelo dia de operação da loja (a API sabe) */
  const [range, setRange] = useState<[string, string] | null>(null);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState(NO_FILTER);
  const [data, setData] = useState<OrderHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const asked = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 350);
    return () => clearTimeout(t);
  }, [typed]);

  const query = useCallback(
    (offset = 0) => {
      const p = new URLSearchParams();
      if (range) {
        p.set('from', range[0]);
        p.set('to', range[1]);
      }
      if (q) p.set('q', q);
      if (filter.payment === 'unpaid') p.set('unpaid', '1');
      for (const [k, v] of Object.entries(filter)) if (v && v !== 'unpaid') p.set(k, v);
      if (offset) p.set('offset', String(offset));
      return p.toString();
    },
    [range, q, filter],
  );

  const load = useCallback(
    async (offset = 0) => {
      const n = ++asked.current;
      setLoading(true);
      try {
        const r = await api<OrderHistory>(`/stores/${storeId}/orders/history?${query(offset)}`);
        if (n !== asked.current) return;
        setData((old) => (offset && old ? { ...r, orders: [...old.orders, ...r.orders] } : r));
        setError('');
      } catch (e) {
        if (n === asked.current) setError((e as Error).message);
      } finally {
        if (n === asked.current) setLoading(false);
      }
    },
    [storeId, query],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const today = data?.today ?? localToday();
  function pick(p: Preset) {
    setPreset(p);
    if (p === 'hoje') setRange(null);
    else if (p !== 'periodo') setRange(rangeOf(p, today));
    else setRange((r) => r ?? [today, today]);
  }

  async function exportAll() {
    setExporting(true);
    setError('');
    try {
      const r = await api<OrderHistory>(`/stores/${storeId}/orders/history/export?${query()}`);
      saveSheet(r, stores.find((s) => s.id === storeId)?.name ?? 'loja');
      if (r.count > r.orders.length) setError(`A planilha saiu com os ${r.orders.length} pedidos mais recentes de ${r.count}. Escolha um período menor para ter todos.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  }

  const filtered = !!q || Object.values(filter).some(Boolean);
  const manyDays = !!data && data.from !== data.to;
  const select = (key: keyof typeof NO_FILTER, label: string, options: [string, string][]) => (
    <Select
      aria-label={label}
      value={filter[key]}
      onChange={(e) => setFilter((f) => ({ ...f, [key]: e.target.value }))}
      className={`min-w-0 ${filter[key] ? 'border-zinc-900! font-medium' : ''}`}
    >
      <option value="">{label}</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </Select>
  );

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Histórico de pedidos</h1>
        {stores.length > 1 && (
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-48" aria-label="Loja">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        )}
        {manager && (
          <Button variant="ghost" className="ml-auto" disabled={exporting || !data?.count} onClick={exportAll}>
            <Download aria-hidden className="h-4 w-4" strokeWidth={1.75} />
            {exporting ? 'Gerando…' : 'Exportar planilha'}
          </Button>
        )}
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-1 rounded-2xl bg-white p-1 ring-1 ring-zinc-200 sm:rounded-full" role="group" aria-label="Período">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              onClick={() => pick(p.id)}
              aria-pressed={preset === p.id}
              className={`rounded-full px-3 py-1 text-sm ${preset === p.id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {preset === 'periodo' && range && <DateRange key={range.join()} from={range[0]} to={range[1]} max={today} onApply={(a, b) => setRange([a, b])} />}
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-[minmax(0,1fr)_repeat(4,auto)]">
        <label className="relative col-span-2 md:col-span-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" strokeWidth={1.75} />
          <input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Número, cliente ou telefone"
            aria-label="Buscar pedido"
            maxLength={60}
            className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </label>
        {select('status', 'Todos os status', [
          ['open', 'Em andamento'],
          ['completed', 'Concluído'],
          ['cancelled', 'Cancelado'],
        ])}
        {select('channel', 'Todos os canais', Object.entries(CHANNEL).map(([k, c]) => [k, c.label]))}
        {select('type', 'Todos os tipos', Object.entries(TYPE_LABEL))}
        {select('payment', 'Todos os pagamentos', [...Object.entries(PAYMENT_LABEL), ['none', 'Sem forma definida'], ['unpaid', 'Ainda a receber']])}
      </div>

      <Alert>{error}</Alert>
      {!data && loading && <p className="text-zinc-500">Carregando…</p>}

      {data && (
        <>
          <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm text-zinc-600" aria-live="polite">
            <span>{manyDays ? `${shortDay(data.from)} a ${shortDay(data.to)}` : shortDay(data.from)}</span>
            {data.totals ? (
              <>
                <span>
                  <strong className="text-zinc-900">{data.totals.orders}</strong> pedido(s)
                </span>
                <span>
                  Total <strong className="tabular-nums text-zinc-900">{formatBRL(data.totals.revenueCents)}</strong>
                </span>
                {data.totals.unpaidCents > 0 && <span>A receber {formatBRL(data.totals.unpaidCents)}</span>}
                {data.totals.cancelled > 0 && <span>{data.totals.cancelled} cancelado(s), fora do total</span>}
              </>
            ) : (
              <span>{data.count} pedido(s)</span>
            )}
            {filtered && (
              <button
                className="font-medium text-zinc-900 underline"
                onClick={() => {
                  setTyped('');
                  setQ('');
                  setFilter(NO_FILTER);
                }}
              >
                Limpar filtros
              </button>
            )}
          </div>

          {data.orders.length === 0 ? (
            <p className="rounded-2xl bg-white p-8 text-center text-sm text-zinc-600 ring-1 ring-zinc-200">
              {filtered ? 'Nenhum pedido com estes filtros no período.' : 'Nenhum pedido no período.'}
            </p>
          ) : (
            <div className={`overflow-x-auto rounded-xl bg-white ring-1 ring-zinc-200 ${loading ? 'opacity-60' : ''}`}>
              <table className="hidden w-full text-sm md:table">
                <thead>
                  <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
                    {['Pedido', 'Data', 'Cliente', 'Canal', 'Tipo', 'Pagamento'].map((h) => (
                      <th key={h} className="px-3 py-2 font-medium">
                        {h}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right font-medium">Total</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.orders.map((o) => (
                    <tr key={o.id} onClick={() => setOpen(o.id)} className="cursor-pointer hover:bg-zinc-50">
                      <td className="whitespace-nowrap px-3 py-2">
                        <button className="font-semibold underline-offset-2 hover:underline focus-visible:underline">#{o.number}</button>
                        {o.externalDisplayId && <span className="block text-xs text-zinc-500">{o.externalDisplayId}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        {shortDay(o.day)} <span className="text-zinc-500">{hour(o.placedAt)}</span>
                      </td>
                      <td className="max-w-52 px-3 py-2">
                        <span className="block truncate">{o.customerName}</span>
                        {o.customerPhone && <span className="block text-xs text-zinc-500">{formatPhone(o.customerPhone)}</span>}
                      </td>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-1.5">
                          <ChannelIcon channel={o.channel} title={CHANNEL[o.channel]?.label} />
                          {channelLabel(o)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {TYPE_LABEL[o.type]}
                        {o.tableLabel && ` ${o.tableLabel}`}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {payment(o)}
                        {!o.isPaid && o.status !== 'cancelled' && <span className="block text-xs text-amber-800">a receber</span>}
                      </td>
                      <td className={`whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums ${o.status === 'cancelled' ? 'text-zinc-500 line-through' : ''}`}>
                        {formatBRL(o.totalCents)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <Status o={o} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <ul className="divide-y divide-zinc-100 md:hidden">
                {data.orders.map((o) => (
                  <li key={o.id}>
                    <button onClick={() => setOpen(o.id)} className="flex w-full flex-col gap-1 px-3 py-2.5 text-left text-sm">
                      <span className="flex w-full items-center gap-2">
                        <strong>#{o.number}</strong>
                        <ChannelIcon channel={o.channel} title={CHANNEL[o.channel]?.label} />
                        <span className="min-w-0 flex-1 truncate">{o.customerName}</span>
                        <strong className={`tabular-nums ${o.status === 'cancelled' ? 'text-zinc-500 line-through' : ''}`}>{formatBRL(o.totalCents)}</strong>
                      </span>
                      <span className="flex w-full items-center gap-2 text-xs text-zinc-600">
                        <span className="min-w-0 flex-1 truncate">
                          {manyDays && `${shortDay(o.day)} `}
                          {hour(o.placedAt)} · {TYPE_LABEL[o.type]} · {payment(o)}
                          {!o.isPaid && o.status !== 'cancelled' && ' · a receber'}
                        </span>
                        <Status o={o} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.orders.length < data.count && (
            <Button variant="ghost" className="self-center" disabled={loading} onClick={() => load(data.orders.length)}>
              {loading ? 'Carregando…' : `Mostrar mais (${data.count - data.orders.length})`}
            </Button>
          )}
        </>
      )}

      {open && (
        <OrderDetailModal
          orderId={open}
          storeName={stores.find((s) => s.id === storeId)?.name ?? ''}
          fromHistory
          onClose={() => setOpen(null)}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}

function Status({ o }: { o: HistoryOrder }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${TAG[o.status]}`}>{STATUS_LABEL[o.status]}</span>
      {o.changed && <span className="text-xs text-zinc-500">alterado</span>}
    </span>
  );
}

const money = (c: number) => (c / 100).toFixed(2).replace('.', ',');
/** texto de cliente que começa com = + - @ viraria fórmula no Excel */
const plain = (s: string | null | undefined) => (s ? (/^[=+\-@\t]/.test(s) ? `'${s}` : s) : '');

const COLUMNS: [string, (o: HistoryOrder) => string][] = [
  ['Pedido', (o) => String(o.number)],
  ['Data', (o) => o.day.split('-').reverse().join('/')],
  ['Hora', (o) => hour(o.placedAt)],
  ['Status', (o) => STATUS_LABEL[o.status]],
  ['Cliente', (o) => plain(o.customerName)],
  ['Telefone', (o) => formatPhone(o.customerPhone)],
  ['Canal', (o) => channelLabel(o)],
  ['Código na plataforma', (o) => plain(o.externalDisplayId)],
  ['Tipo', (o) => TYPE_LABEL[o.type]],
  ['Mesa', (o) => plain(o.tableLabel)],
  ['Pagamento', payment],
  ['Pago', (o) => (o.isPaid ? 'Sim' : 'Não')],
  ['Itens', (o) => plain(o.itemsText)],
  ['Produtos', (o) => money(o.subtotalCents)],
  ['Entrega', (o) => money(o.deliveryFeeCents)],
  ['Taxa de serviço', (o) => money(o.serviceFeeCents)],
  ['Taxa extra', (o) => money(o.extraFeeCents)],
  ['Desconto', (o) => money(o.discountCents)],
  ['Total', (o) => money(o.totalCents)],
  ['Motivo do cancelamento', (o) => plain(o.cancelReason)],
];

function saveSheet(r: OrderHistory, store: string) {
  const slug = store
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w]+/g, '-')
    .toLowerCase();
  downloadCsv(`pedidos-${slug}-${r.from}${r.from === r.to ? '' : `-a-${r.to}`}.csv`, [COLUMNS.map(([h]) => h), ...r.orders.map((o) => COLUMNS.map(([, f]) => f(o)))]);
}
