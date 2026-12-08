'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Checkbox, Field, Input, Modal, Select } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import { when } from '@/lib/cash';
import { formatPhone } from '@/lib/orders';

type SettleMethod = 'cash' | 'pix' | 'credit_card' | 'debit_card' | 'payroll' | 'other';
const METHOD_LABEL: Record<SettleMethod, string> = {
  cash: 'Dinheiro (entra na gaveta)',
  pix: 'Pix',
  credit_card: 'Cartão de crédito',
  debit_card: 'Cartão de débito',
  payroll: 'Desconto no salário',
  other: 'Outro',
};

interface TabOrder {
  id: string;
  number: number;
  placedAt: string;
  customerName: string;
  customerPhone: string | null;
  totalCents: number;
  status: string;
  settledAt: string | null;
  settledWith: SettleMethod | null;
  settledByName: string | null;
  person: string;
}
interface TabPerson {
  person: string;
  name: string;
  phone: string | null;
  orders: number;
  totalCents: number;
  since: string;
}
interface TabsList {
  status: 'open' | 'settled';
  people: TabPerson[];
  orders: TabOrder[];
  totalCents: number;
}

/** Fiado da loja: o que está em aberto, por pessoa, e a baixa (gerente e dono). */
export function TabsView({ storeId }: { storeId: string }) {
  const [status, setStatus] = useState<'open' | 'settled'>('open');
  const [data, setData] = useState<TabsList | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [paying, setPaying] = useState<TabPerson | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api<TabsList>(`/stores/${storeId}/tabs?status=${status}`)
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [storeId, status],
  );
  useEffect(() => {
    load();
  }, [load]);

  const ordersOf = (p: string) => data?.orders.filter((o) => o.person === p) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200">
          {(
            [
              ['open', 'Em aberto'],
              ['settled', 'Recebidos (30 dias)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                setStatus(id);
                setData(null);
              }}
              className={`rounded-full px-3 py-1 text-sm ${status === id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {data && (
          <p className="text-sm text-zinc-600">
            {status === 'open' ? 'Total em aberto' : 'Total recebido'}: <strong>{formatBRL(data.totalCents)}</strong> · {data.people.length} pessoa(s)
          </p>
        )}
      </div>

      {error && <Alert>{error}</Alert>}
      {done && <Alert kind="success">{done}</Alert>}
      {!data && !error && <p className="text-zinc-500">Carregando…</p>}

      {data && (
        <Card>
          {data.people.length === 0 ? (
            <p className="text-sm text-zinc-500">{status === 'open' ? 'Ninguém está devendo.' : 'Nenhum fiado recebido nos últimos 30 dias.'}</p>
          ) : (
            <ul className="divide-y divide-zinc-100 text-sm">
              {data.people.map((p) => (
                <li key={p.person} className="py-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === p.person ? null : p.person)}>
                      <p className="font-medium">{p.name}</p>
                      <p className="text-xs text-zinc-500">
                        {p.phone ? `${formatPhone(p.phone)} · ` : ''}
                        {p.orders} pedido(s){status === 'open' ? ` · desde ${when(p.since)}` : ''} · {open === p.person ? 'esconder' : 'ver pedidos'}
                      </p>
                    </button>
                    <span className="font-semibold tabular-nums">{formatBRL(p.totalCents)}</span>
                    {status === 'open' && (
                      <Button className="px-3! py-1!" onClick={() => setPaying(p)}>
                        Receber
                      </Button>
                    )}
                  </div>
                  {open === p.person && (
                    <ul className="mt-2 flex flex-col gap-1 rounded-lg bg-zinc-50 p-2 text-xs">
                      {ordersOf(p.person).map((o) => (
                        <li key={o.id} className="flex flex-wrap gap-x-3">
                          <span className="font-medium">#{o.number}</span>
                          <span className="text-zinc-500">{when(o.placedAt)}</span>
                          {o.settledAt && (
                            <span className="text-zinc-500">
                              recebido {when(o.settledAt)}
                              {o.settledWith ? ` · ${METHOD_LABEL[o.settledWith].replace(' (entra na gaveta)', '')}` : ''}
                              {o.settledByName ? ` · ${o.settledByName}` : ''}
                            </span>
                          )}
                          <span className="ml-auto tabular-nums">{formatBRL(o.totalCents)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {paying && (
        <SettleModal
          storeId={storeId}
          person={paying}
          orders={ordersOf(paying.person)}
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

function SettleModal({
  storeId,
  person,
  orders,
  onClose,
  onDone,
}: {
  storeId: string;
  person: TabPerson;
  orders: TabOrder[];
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(orders.map((o) => o.id)));
  const [method, setMethod] = useState<SettleMethod>('payroll');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const total = orders.filter((o) => picked.has(o.id)).reduce((n, o) => n + o.totalCents, 0);

  function toggle(id: string) {
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function settle() {
    if (!picked.size) return setError('Escolha pelo menos um pedido');
    setBusy(true);
    try {
      const r = await api<{ orders: number; totalCents: number; cashMovementId: string | null }>(`/stores/${storeId}/tabs/settle`, {
        method: 'POST',
        json: { orderIds: [...picked], method, notes: notes || undefined },
      });
      onDone(`${person.name}: ${formatBRL(r.totalCents)} recebido${r.cashMovementId ? ', lançado como reforço no caixa' : ''}.`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Receber fiado de ${person.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={settle} disabled={busy || !picked.size}>
            Receber {formatBRL(total)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-col gap-1.5 rounded-xl bg-zinc-50 p-3">
          {orders.map((o) => (
            <div key={o.id} className="flex items-center gap-2">
              <Checkbox label={`#${o.number} · ${when(o.placedAt)}`} checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
              <span className="ml-auto tabular-nums">{formatBRL(o.totalCents)}</span>
            </div>
          ))}
        </div>
        <Field label="Como pagou">
          <Select value={method} onChange={(e) => setMethod(e.target.value as SettleMethod)}>
            {(Object.keys(METHOD_LABEL) as SettleMethod[]).map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </Select>
        </Field>
        {method === 'cash' && <p className="text-xs text-zinc-500">O valor entra como reforço &quot;Fiado recebido&quot; no caixa aberto.</p>}
        <Field label="Observação (opcional)">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} placeholder="ex.: folha de dezembro" />
        </Field>
      </div>
    </Modal>
  );
}
