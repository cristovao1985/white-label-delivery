'use client';

import { useCallback, useEffect, useState } from 'react';
import { DateRange, localToday } from '@/components/date-range';
import { Alert, Badge, Button, Card } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import { KIND_LABEL, TAB_METHOD_LABEL, type TabMethod, type TabOrder, type TabPayment, type TabPerson } from '@/lib/customers';
import { formatPhone } from '@/lib/orders';
import { addDays } from '@/lib/reports';
import { ChargeTabModal } from './charge-tab';
import { ReceiveTabModal, TabPaymentList } from './receive-tab';

type OpenTabs = { status: 'open'; people: TabPerson[]; orders: TabOrder[]; totalCents: number };
type Received = { status: 'settled'; payments: TabPayment[]; totalCents: number };

/** Fiado da loja: quem deve quanto e o que já foi recebido. */
export function TabsView({ storeId, acceptsTab, onOpenCustomer }: { storeId: string; acceptsTab: boolean; onOpenCustomer: (id: string) => void }) {
  const today = localToday();
  const [status, setStatus] = useState<'open' | 'settled'>('open');
  const [range, setRange] = useState<[string, string]>([addDays(today, -29), today]);
  const [data, setData] = useState<OpenTabs | Received | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [paying, setPaying] = useState<TabPerson | null>(null);
  const [charging, setCharging] = useState(false);

  const load = useCallback(
    () =>
      api<OpenTabs | Received>(`/stores/${storeId}/tabs?status=${status}${status === 'settled' ? `&from=${range[0]}&to=${range[1]}` : ''}`)
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [storeId, status, range],
  );
  useEffect(() => {
    load();
  }, [load]);

  const byMethod =
    data?.status === 'settled'
      ? Object.entries(data.payments.reduce<Partial<Record<TabMethod, number>>>((m, p) => ({ ...m, [p.method]: (m[p.method] ?? 0) + p.amountCents }), {})).sort((a, b) => b[1] - a[1])
      : [];

  return (
    <div className="flex flex-col gap-4">
      {!acceptsTab && <Alert kind="info">Esta loja não vende fiado. Para ligar, marque “Vender fiado” em Lojas → Dados.</Alert>}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200">
          {(
            [
              ['open', 'Em aberto'],
              ['settled', 'Recebidos'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={status === id}
              onClick={() => {
                if (status === id) return;
                setStatus(id);
                setData(null);
              }}
              className={`rounded-full px-3 py-1 text-sm ${status === id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {status === 'settled' && <DateRange key={range.join()} from={range[0]} to={range[1]} max={today} onApply={(a, b) => setRange([a, b])} />}
        <Button variant="ghost" className="ml-auto" onClick={() => setCharging(true)}>
          Lançar na conta
        </Button>
      </div>

      <Alert>{error}</Alert>
      {done && <Alert kind="success">{done}</Alert>}
      {!data && !error && <p className="text-zinc-500">Carregando…</p>}

      {data?.status === 'open' && (
        <>
          {data.people.length > 0 && (
            <p className="text-sm text-zinc-600">
              Total em aberto: <strong className="tabular-nums text-zinc-900">{formatBRL(data.totalCents)}</strong> · {data.people.length} {data.people.length === 1 ? 'pessoa' : 'pessoas'}
            </p>
          )}
          <Card>
            {data.people.length === 0 ? (
              <p className="text-sm text-zinc-600">Ninguém está devendo. Os pedidos com pagamento “Fiado” aparecem aqui. Dívida do caderno ou vale: use Lançar na conta.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {data.people.map((p) => (
                  <li key={p.customerId} className="flex flex-wrap items-center gap-3 py-2.5">
                    <button className="min-w-40 flex-1 text-left" onClick={() => onOpenCustomer(p.customerId)}>
                      <span className="font-medium underline-offset-2 hover:underline">{p.name}</span>{' '}
                      {p.kind !== 'customer' && <Badge>{KIND_LABEL[p.kind]}</Badge>}
                      <span className="block text-xs text-zinc-500">
                        {p.phone ? `${formatPhone(p.phone)} · ` : ''}
                        {[p.orders && `${p.orders} ${p.orders === 1 ? 'pedido' : 'pedidos'}`, p.charges && `${p.charges} ${p.charges === 1 ? 'lançamento' : 'lançamentos'}`].filter(Boolean).join(' e ')} desde{' '}
                        {new Date(p.since).toLocaleDateString('pt-BR')}
                        {p.tabLimitCents != null ? ` · limite ${formatBRL(p.tabLimitCents)}` : ''}
                      </span>
                    </button>
                    <span className="font-semibold tabular-nums">{formatBRL(p.openCents)}</span>
                    <Button className="px-3! py-1!" onClick={() => setPaying(p)}>
                      Receber
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      {data?.status === 'settled' && (
        <>
          {data.payments.length > 0 && (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-zinc-600">
              <span>
                Total: <strong className="tabular-nums text-zinc-900">{formatBRL(data.totalCents)}</strong>
              </span>
              {byMethod.map(([m, cents]) => (
                <span key={m}>
                  {TAB_METHOD_LABEL[m as TabMethod]} {formatBRL(cents)}
                </span>
              ))}
            </p>
          )}
          <Card>
            {data.payments.length === 0 ? (
              <p className="text-sm text-zinc-600">Nenhum fiado recebido no período.</p>
            ) : (
              <TabPaymentList storeId={storeId} list={data.payments} showName onUndone={load} />
            )}
          </Card>
        </>
      )}

      {charging && (
        <ChargeTabModal
          storeId={storeId}
          onClose={() => setCharging(false)}
          onDone={(msg) => {
            setCharging(false);
            setDone(msg);
            load();
          }}
        />
      )}
      {paying && data?.status === 'open' && (
        <ReceiveTabModal
          storeId={storeId}
          person={paying}
          orders={data.orders.filter((o) => o.customerId === paying.customerId)}
          onClose={() => setPaying(null)}
          onDone={(msg) => {
            setPaying(null);
            setDone(msg);
            load();
          }}
        />
      )}
    </div>
  );
}
