'use client';

import { Download, Search, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Checkbox, Select } from '@/components/ui';
import { api, formatBRL, type StoreSummary } from '@/lib/api';
import { KIND_LABEL, type CustomerKind, type CustomerList } from '@/lib/customers';
import { downloadCsv } from '@/lib/menu-sheet';
import { formatPhone } from '@/lib/orders';
import { CustomerForm, CustomerModal } from './customer-modal';
import { TabsView } from './tabs-view';

const KIND_TONE = { customer: 'zinc', employee: 'brand', courier: 'amber' } as const;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');
const money = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/** Clientes e fiado: cadastro de quem compra (funcionários e entregadores inclusive) e a conta de cada um. */
export function CustomersView({ stores, initialStoreId, initialTab }: { stores: StoreSummary[]; initialStoreId: string; initialTab: 'list' | 'tabs' }) {
  const [storeId, setStoreId] = useState(initialStoreId);
  const [tab, setTab] = useState(initialTab);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  /** recarrega a lista depois de mexer na ficha */
  const [version, setVersion] = useState(0);
  const store = stores.find((s) => s.id === storeId);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Clientes e fiado</h1>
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
          {(
            [
              ['list', 'Clientes'],
              ['tabs', 'Fiado'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={`rounded-full px-3 py-1 text-sm ${tab === id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <Button onClick={() => setCreating(true)}>
          <UserPlus aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          Novo cadastro
        </Button>
      </header>

      {tab === 'tabs' ? (
        <TabsView key={`${storeId}-${version}`} storeId={storeId} acceptsTab={!!store?.acceptsTab} onOpenCustomer={setOpen} />
      ) : (
        <List key={storeId} storeId={storeId} storeName={store?.name ?? 'loja'} version={version} onOpen={setOpen} />
      )}

      {creating && (
        <CustomerForm
          onClose={() => setCreating(false)}
          onSaved={(id) => {
            setCreating(false);
            setVersion((v) => v + 1);
            setOpen(id);
          }}
        />
      )}
      {open && <CustomerModal storeId={storeId} storeName={store?.name ?? ''} id={open} onClose={() => setOpen(null)} onChanged={() => setVersion((v) => v + 1)} />}
    </div>
  );
}

function List({ storeId, storeName, version, onOpen }: { storeId: string; storeName: string; version: number; onOpen: (id: string) => void }) {
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<CustomerKind | ''>('');
  const [owing, setOwing] = useState(false);
  const [sort, setSort] = useState('recent');
  const [data, setData] = useState<CustomerList | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const asked = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 350);
    return () => clearTimeout(t);
  }, [typed]);

  const query = useCallback(
    (offset = 0) => new URLSearchParams({ sort, ...(q ? { q } : {}), ...(kind ? { kind } : {}), ...(owing ? { owing: '1' } : {}), ...(offset ? { offset: String(offset) } : {}) }).toString(),
    [sort, q, kind, owing],
  );
  const load = useCallback(
    async (offset = 0) => {
      const n = ++asked.current;
      setLoading(true);
      try {
        const r = await api<CustomerList>(`/stores/${storeId}/customers?${query(offset)}`);
        if (n !== asked.current) return;
        setData((old) => (offset && old ? { ...r, customers: [...old.customers, ...r.customers] } : r));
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
  }, [load, version]);

  async function exportAll() {
    setExporting(true);
    setError('');
    try {
      const r = await api<CustomerList>(`/stores/${storeId}/customers/export?${query()}`);
      const slug = storeName.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').toLowerCase();
      downloadCsv(`clientes-${slug}.csv`, [
        ['Nome', 'Tipo', 'WhatsApp', 'Pedidos', 'Total comprado', 'Último pedido', 'Fiado em aberto', 'Limite de fiado', 'Observação'],
        ...r.customers.map((c) => [
          c.name,
          KIND_LABEL[c.kind],
          formatPhone(c.phone),
          String(c.orders),
          money(c.spentCents),
          day(c.lastOrderAt),
          money(c.openCents),
          c.tabLimitCents != null ? money(c.tabLimitCents) : '',
          c.notes ?? '',
        ]),
      ]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  }

  const filtered = !!q || !!kind || owing;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative w-full sm:w-auto sm:min-w-64 sm:flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" strokeWidth={1.75} />
          <input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Nome ou telefone"
            aria-label="Buscar cliente"
            maxLength={60}
            className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </label>
        <Select value={kind} onChange={(e) => setKind(e.target.value as CustomerKind | '')} aria-label="Tipo" className="w-auto">
          <option value="">Todos os tipos</option>
          {(Object.keys(KIND_LABEL) as CustomerKind[]).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar" className="w-auto">
          <option value="recent">Pedido mais recente</option>
          <option value="spent">Quem mais compra</option>
          <option value="owing">Maior fiado</option>
          <option value="name">Nome</option>
        </Select>
        <Checkbox label="Só quem deve" checked={owing} onChange={(e) => setOwing(e.target.checked)} />
        <Button variant="ghost" disabled={exporting || !data?.count} onClick={exportAll}>
          <Download aria-hidden className="h-4 w-4" strokeWidth={1.75} />
          {exporting ? 'Gerando…' : 'Exportar planilha'}
        </Button>
      </div>

      <Alert>{error}</Alert>
      {!data && loading && <p className="text-zinc-500">Carregando…</p>}
      {data && (
        <>
          <p className="text-sm text-zinc-600" aria-live="polite">
            <strong className="text-zinc-900">{data.count}</strong> {data.count === 1 ? 'cadastro' : 'cadastros'}
            {data.openCents > 0 && (
              <>
                {' '}
                · {data.owing} {data.owing === 1 ? 'deve' : 'devem'} <strong className="tabular-nums text-zinc-900">{formatBRL(data.openCents)}</strong> no fiado
              </>
            )}
          </p>
          {data.customers.length === 0 ? (
            <p className="rounded-2xl bg-white p-8 text-center text-sm text-zinc-600 ring-1 ring-zinc-200">
              {filtered ? 'Ninguém com estes filtros.' : 'Quem pedir com telefone aparece aqui. Funcionários e entregadores podem ser cadastrados em Novo cadastro.'}
            </p>
          ) : (
            <div className={`overflow-hidden rounded-xl bg-white ring-1 ring-zinc-200 ${loading ? 'opacity-60' : ''}`}>
              <table className="hidden w-full text-sm md:table">
                <thead>
                  <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
                    <th className="px-3 py-2 font-medium">Nome</th>
                    <th className="px-3 py-2 font-medium">WhatsApp</th>
                    <th className="px-3 py-2 text-right font-medium">Pedidos</th>
                    <th className="px-3 py-2 text-right font-medium">Total comprado</th>
                    <th className="px-3 py-2 font-medium">Último pedido</th>
                    <th className="px-3 py-2 text-right font-medium">Fiado em aberto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.customers.map((c) => (
                    <tr key={c.id} onClick={() => onOpen(c.id)} className="cursor-pointer hover:bg-zinc-50">
                      <td className="max-w-72 px-3 py-2">
                        <button className="mr-2 text-left font-medium underline-offset-2 hover:underline focus-visible:underline">{c.name}</button>
                        {c.kind !== 'customer' && <Badge tone={KIND_TONE[c.kind]}>{KIND_LABEL[c.kind]}</Badge>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-zinc-600">{formatPhone(c.phone)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.orders}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatBRL(c.spentCents)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{day(c.lastOrderAt)}</td>
                      <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${c.openCents ? 'font-semibold text-amber-800' : 'text-zinc-400'}`}>{c.openCents ? formatBRL(c.openCents) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="divide-y divide-zinc-100 md:hidden">
                {data.customers.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => onOpen(c.id)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{c.name}</span> {c.kind !== 'customer' && <Badge tone={KIND_TONE[c.kind]}>{KIND_LABEL[c.kind]}</Badge>}
                        <span className="block text-xs text-zinc-500">
                          {c.phone ? `${formatPhone(c.phone)} · ` : ''}
                          {c.orders} {c.orders === 1 ? 'pedido' : 'pedidos'} · {formatBRL(c.spentCents)}
                        </span>
                      </span>
                      {c.openCents > 0 && <span className="text-right text-xs text-amber-800">deve {formatBRL(c.openCents)}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.customers.length < data.count && (
            <Button variant="ghost" className="self-center" disabled={loading} onClick={() => load(data.customers.length)}>
              Mostrar mais
            </Button>
          )}
        </>
      )}
    </>
  );
}
