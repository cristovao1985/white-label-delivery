'use client';

import { ArrowDownCircle, ArrowUpCircle, Lock, Trash2, Unlock } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { api, formatBRL, parseBRL, type StoreSummary } from '@/lib/api';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  when,
  type CashMovement,
  type CashSummary,
  type CurrentCash,
  type MovementCategory,
  type MovementKind,
} from '@/lib/cash';
import type { Courier } from '@/lib/deliveries';
import { CHANNEL, PAYMENT_LABEL, type OrderChannel } from '@/lib/orders';
import { useCan } from '@/lib/permissions';
import { CashHistory } from './cash-history';

const paymentLabel = (p: string | null) => (p ? (PAYMENT_LABEL[p as keyof typeof PAYMENT_LABEL] ?? p) : 'Sem forma de pagamento');
export const channelName = (c: OrderChannel) => CHANNEL[c]?.label ?? c;

/** Lista com barra de participação: forma de pagamento ou plataforma. */
export function Split({ rows, label, total }: { rows: { key: string; label: string; orders: number; totalCents: number }[]; label: string; total: number }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-zinc-700">{label}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-500">Nenhum pedido.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <li key={r.key} className="text-sm">
              <div className="mb-1 flex items-baseline gap-2">
                <span className="font-medium">{r.label}</span>
                <span className="text-xs text-zinc-500">{r.orders} pedido(s)</span>
                <span className="ml-auto tabular-nums">{formatBRL(r.totalCents)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
                <div className="h-full rounded-full bg-brand" style={{ width: `${total ? (r.totalCents / total) * 100 : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Totais de um caixa: vendas, gaveta, pagamentos e plataformas. */
export function SummaryView({ s, counted }: { s: CashSummary; counted?: number | null }) {
  const diff = counted != null ? counted - s.expectedCashCents : null;
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Vendas" value={formatBRL(s.salesCents)} hint={`${s.orders} pedido(s)`} />
        <Stat label="Dinheiro na gaveta (esperado)" value={formatBRL(s.expectedCashCents)} hint="fundo + dinheiro + reforços − sangrias" strong />
        <Stat label="Sangrias" value={formatBRL(s.withdrawalsCents)} hint="saiu da gaveta" />
        <Stat label="Reforços" value={formatBRL(s.depositsCents)} hint={`fundo de troco ${formatBRL(s.openingCents)}`} />
      </div>
      {diff != null && (
        <p className={`rounded-lg px-3 py-2 text-sm ${diff === 0 ? 'bg-emerald-50 text-emerald-900' : diff > 0 ? 'bg-sky-50 text-sky-900' : 'bg-red-50 text-red-800'}`}>
          Contado na gaveta: <strong>{formatBRL(counted!)}</strong> ·{' '}
          {diff === 0 ? 'bateu certinho' : diff > 0 ? `sobrou ${formatBRL(diff)}` : `faltou ${formatBRL(-diff)}`}
        </p>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Split
          label="Por forma de pagamento"
          total={s.salesCents}
          rows={s.byPayment.map((p) => ({ key: p.paymentMethod ?? 'none', label: paymentLabel(p.paymentMethod), orders: p.orders, totalCents: p.totalCents }))}
        />
        <Split
          label="Por plataforma"
          total={s.salesCents}
          rows={s.byChannel.map((c) => ({ key: c.channel, label: channelName(c.channel), orders: c.orders, totalCents: c.totalCents }))}
        />
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
        {s.unpaid.orders > 0 && (
          <span>
            A receber: {s.unpaid.orders} pedido(s), {formatBRL(s.unpaid.totalCents)}
          </span>
        )}
        {s.cancelled.orders > 0 && (
          <span>
            Cancelados (fora da soma): {s.cancelled.orders}, {formatBRL(s.cancelled.totalCents)}
          </span>
        )}
        {s.inProgress > 0 && <span>Em andamento: {s.inProgress}</span>}
      </p>
    </div>
  );
}

function Stat({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ring-1 ${strong ? 'bg-brand/5 ring-brand/30' : 'bg-white ring-zinc-200'}`}>
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-zinc-400">{hint}</p>}
    </div>
  );
}

export function MovementList({ list, onRemove }: { list: CashMovement[]; onRemove?: (m: CashMovement) => void }) {
  if (!list.length) return <p className="text-sm text-zinc-500">Nenhuma sangria ou reforço.</p>;
  return (
    <ul className="divide-y divide-zinc-100">
      {list.map((m) => (
        <li key={m.id} className="flex items-center gap-3 py-2 text-sm">
          {m.kind === 'withdrawal' ? (
            <ArrowUpCircle aria-label="Sangria" className="h-5 w-5 shrink-0 text-red-500" strokeWidth={1.75} />
          ) : (
            <ArrowDownCircle aria-label="Reforço" className="h-5 w-5 shrink-0 text-emerald-600" strokeWidth={1.75} />
          )}
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {m.kind === 'withdrawal' ? 'Sangria' : 'Reforço'} · {CATEGORY_LABEL[m.category]}
              {m.courierName ? `: ${m.courierName}` : ''}
            </p>
            <p className="truncate text-xs text-zinc-500">
              {when(m.createdAt)}
              {m.createdByName ? ` · ${m.createdByName}` : ''}
              {m.description ? ` · ${m.description}` : ''}
            </p>
          </div>
          <span className={`tabular-nums ${m.kind === 'withdrawal' ? 'text-red-600' : 'text-emerald-700'}`}>
            {m.kind === 'withdrawal' ? '− ' : '+ '}
            {formatBRL(m.amountCents)}
          </span>
          {onRemove && (
            <button onClick={() => onRemove(m)} className="rounded p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label="Apagar lançamento" title="Apagar lançamento">
              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function CashView({ stores, initialStoreId }: { stores: StoreSummary[]; initialStoreId: string }) {
  const can = useCan();
  const manager = can('cash.manage');
  const [storeId, setStoreId] = useState(initialStoreId);
  const [tab, setTab] = useState<'current' | 'history'>('current');
  const [cash, setCash] = useState<CurrentCash | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState('');
  const [openingNotes, setOpeningNotes] = useState('');
  const [movement, setMovement] = useState<MovementKind | null>(null);
  const [closing, setClosing] = useState(false);
  const [done, setDone] = useState('');

  const load = useCallback(
    () =>
      api<CurrentCash>(`/stores/${storeId}/cash/current`)
        .then((c) => {
          setCash(c);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [storeId],
  );

  useEffect(() => {
    queueMicrotask(() => setCash(null));
    load();
    // totais ao vivo enquanto a tela está aberta
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  async function openRegister() {
    setBusy(true);
    try {
      await api(`/stores/${storeId}/cash/open`, { method: 'POST', json: { openingCents: opening ? parseBRL(opening) : 0, notes: openingNotes || undefined } });
      setOpening('');
      setOpeningNotes('');
      setDone('Caixa aberto.');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeMovement(m: CashMovement) {
    if (!confirm(`Apagar ${m.kind === 'withdrawal' ? 'a sangria' : 'o reforço'} de ${formatBRL(m.amountCents)}?`)) return;
    try {
      await api(`/stores/${storeId}/cash/movements/${m.id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const reg = cash?.register;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Caixa</h1>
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
          <div className="flex gap-1 rounded-full bg-white p-1 ring-1 ring-zinc-200 md:ml-auto">
            {(
              [
                ['current', 'Caixa atual'],
                ['history', 'Consultar caixas'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`rounded-full px-3 py-1 text-sm ${tab === id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      {error && <Alert>{error}</Alert>}
      {done && <Alert kind="success">{done}</Alert>}

      {tab === 'history' && manager ? (
        <CashHistory storeId={storeId} />
      ) : !cash ? (
        <p className="text-zinc-500">Carregando…</p>
      ) : !reg ? (
        <Card title="Caixa fechado">
          <div className="flex max-w-md flex-col gap-3">
            <p className="text-sm text-zinc-600">Abra o caixa para começar o expediente. Os pedidos feitos com o caixa aberto entram na conta dele.</p>
            <Field label="Fundo de troco (R$)" hint="Quanto de dinheiro tem na gaveta agora.">
              <Input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0,00" autoFocus />
            </Field>
            <Field label="Observação (opcional)">
              <Input value={openingNotes} onChange={(e) => setOpeningNotes(e.target.value)} maxLength={300} />
            </Field>
            <Button onClick={openRegister} disabled={busy} className="self-start">
              <Unlock aria-hidden className="h-4 w-4" strokeWidth={1.75} />
              Abrir caixa
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <section className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-50 px-4 py-3 ring-1 ring-emerald-100">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            <div className="min-w-0 flex-1 text-sm text-emerald-950">
              <strong>Caixa aberto</strong> desde {when(reg.openedAt)}
              {reg.openedByName ? ` por ${reg.openedByName}` : ''} · fundo de troco {formatBRL(reg.openingCents)}
              {reg.openingNotes ? ` · ${reg.openingNotes}` : ''}
            </div>
            <Button variant="ghost" onClick={() => setMovement('withdrawal')}>
              <ArrowUpCircle aria-hidden className="h-4 w-4 text-red-500" strokeWidth={1.75} />
              Sangria
            </Button>
            <Button variant="ghost" onClick={() => setMovement('deposit')}>
              <ArrowDownCircle aria-hidden className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
              Reforço
            </Button>
            {manager && (
              <Button onClick={() => setClosing(true)}>
                <Lock aria-hidden className="h-4 w-4" strokeWidth={1.75} />
                Fechar caixa
              </Button>
            )}
          </section>

          {manager && cash.summary && (
            <Card title="Resumo do caixa">
              <SummaryView s={cash.summary} />
            </Card>
          )}

          <Card title="Sangrias e reforços">
            <MovementList list={cash.movements ?? []} onRemove={manager ? removeMovement : undefined} />
          </Card>

          {!manager && <p className="text-xs text-zinc-500">O fechamento e os totais ficam com o gerente.</p>}
        </>
      )}

      {movement && (
        <MovementModal
          storeId={storeId}
          kind={movement}
          onClose={() => setMovement(null)}
          onSaved={() => {
            setMovement(null);
            load();
          }}
        />
      )}
      {closing && cash?.summary && (
        <CloseModal
          storeId={storeId}
          summary={cash.summary}
          onClose={() => setClosing(false)}
          onClosed={(msg) => {
            setClosing(false);
            setDone(msg);
            load();
          }}
        />
      )}
    </div>
  );
}

function MovementModal({ storeId, kind, onClose, onSaved }: { storeId: string; kind: MovementKind; onClose: () => void; onSaved: () => void }) {
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<MovementCategory>(CATEGORIES[kind][0]);
  const [courierId, setCourierId] = useState('');
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (kind !== 'withdrawal') return;
    api<Courier[]>('/couriers')
      .then((list) => setCouriers(list.filter((c) => c.isActive !== false)))
      .catch(() => setCouriers([]));
  }, [kind]);

  async function save() {
    const cents = amount ? parseBRL(amount) : 0;
    if (cents <= 0) return setError('Informe o valor');
    setBusy(true);
    try {
      await api(`/stores/${storeId}/cash/movements`, {
        method: 'POST',
        json: { kind, category, amountCents: cents, description: description || undefined, courierId: category === 'courier' && courierId ? courierId : undefined },
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={kind === 'withdrawal' ? 'Sangria: tirar dinheiro do caixa' : 'Reforço: colocar dinheiro no caixa'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={busy}>
            {kind === 'withdrawal' ? 'Lançar sangria' : 'Lançar reforço'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Alert>{error}</Alert>}
        <Field label="Valor (R$)">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" autoFocus />
        </Field>
        <Field label={kind === 'withdrawal' ? 'Para quê' : 'Motivo'}>
          <Select value={category} onChange={(e) => setCategory(e.target.value as MovementCategory)}>
            {CATEGORIES[kind].map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
        {category === 'courier' && couriers.length > 0 && (
          <Field label="Entregador">
            <Select value={courierId} onChange={(e) => setCourierId(e.target.value)}>
              <option value="">Escolha…</option>
              {couriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Descrição (opcional)" hint={kind === 'withdrawal' ? 'Ex.: gás, verduras, diária do motoboy' : 'Ex.: troco trazido do banco'}>
          <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
        </Field>
      </div>
    </Modal>
  );
}

function CloseModal({ storeId, summary, onClose, onClosed }: { storeId: string; summary: CashSummary; onClose: () => void; onClosed: (msg: string) => void }) {
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const countedCents = counted.trim() ? parseBRL(counted) : null;
  const diff = countedCents != null ? countedCents - summary.expectedCashCents : null;

  async function close() {
    if (countedCents == null) return setError('Informe quanto de dinheiro tem na gaveta');
    setBusy(true);
    try {
      const r = await api<{ differenceCents: number }>(`/stores/${storeId}/cash/close`, { method: 'POST', json: { countedCashCents: countedCents, notes: notes || undefined } });
      const d = r.differenceCents;
      onClosed(`Caixa fechado. ${d === 0 ? 'O dinheiro bateu.' : d > 0 ? `Sobrou ${formatBRL(d)}.` : `Faltou ${formatBRL(-d)}.`}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Fechar caixa"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={close} disabled={busy}>
            Fechar caixa
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert>{error}</Alert>}
        {summary.inProgress > 0 && (
          <Alert kind="info">
            Ainda há {summary.inProgress} pedido(s) em andamento. Eles entram neste caixa; o que for pago em dinheiro depois do fechamento fica fora da gaveta
            contada.
          </Alert>
        )}
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg bg-zinc-50 p-3">
            <p className="text-xs text-zinc-500">Vendas do caixa</p>
            <p className="font-semibold tabular-nums">{formatBRL(summary.salesCents)}</p>
          </div>
          <div className="rounded-lg bg-brand/5 p-3 ring-1 ring-brand/30">
            <p className="text-xs text-zinc-500">Dinheiro esperado na gaveta</p>
            <p className="font-semibold tabular-nums">{formatBRL(summary.expectedCashCents)}</p>
          </div>
        </div>
        <Field label="Dinheiro contado na gaveta (R$)" hint="Conte as notas e moedas e digite o total.">
          <Input inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} placeholder="0,00" autoFocus />
        </Field>
        {diff != null && (
          <p className={`rounded-lg px-3 py-2 text-sm font-medium ${diff === 0 ? 'bg-emerald-50 text-emerald-900' : diff > 0 ? 'bg-sky-50 text-sky-900' : 'bg-red-50 text-red-800'}`}>
            {diff === 0 ? 'Bateu certinho.' : diff > 0 ? `Sobrando ${formatBRL(diff)}.` : `Faltando ${formatBRL(-diff)}.`}
          </p>
        )}
        <Field label="Observação (opcional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}
