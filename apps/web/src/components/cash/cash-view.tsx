'use client';

import { ArrowDownCircle, ArrowUpCircle, Lock, Printer, Trash2, Unlock } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, Card, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { api, formatBRL, parseBRL, type StoreSummary } from '@/lib/api';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  moneyParts,
  movementsByCategory,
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
import { printCash } from './print-cash';
import { TabReceived } from './tab-received';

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

/** Linha de uma conta: rótulo à esquerda, valor à direita (com sinal). */
function Row({ label, value, sign, strong, muted }: { label: ReactNode; value: number; sign?: '+' | '−'; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex items-baseline gap-2 py-1 text-sm ${strong ? 'mt-1 border-t border-zinc-200 pt-2 font-semibold' : ''} ${muted ? 'pl-4 text-xs text-zinc-500' : ''}`}>
      <span className="min-w-0 flex-1">{label}</span>
      <span className={`tabular-nums ${sign === '−' && !muted ? 'text-red-600' : ''}`}>
        {sign ? `${sign} ` : ''}
        {formatBRL(value)}
      </span>
    </div>
  );
}

/**
 * Totais de um caixa, em duas contas separadas:
 *   Faturamento: quanto a loja vendeu (produtos + entregas + taxa de serviço − descontos), sem cancelados;
 *   Gaveta: o dinheiro físico (fundo + vendas em dinheiro + reforços − sangrias).
 */
export function SummaryView({ s, counted, movements }: { s: CashSummary; counted?: number | null; movements?: CashMovement[] }) {
  const diff = counted != null ? counted - s.expectedCashCents : null;
  const received = s.salesCents - s.unpaid.totalCents;
  const hasParts = s.itemsCents != null;
  const cats = movements ? movementsByCategory(movements) : [];
  const money = moneyParts(s);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Total do caixa" value={formatBRL(money.totalCents)} hint={money.tabSoldCents || money.received.length ? 'fundo + vendas sem o fiado + fiado recebido + reforços − sangrias' : 'fundo de troco + faturamento + reforços − sangrias'} strong />
        <Stat label="Faturamento" value={formatBRL(s.salesCents)} hint={`${s.orders} pedido(s), sem os cancelados`} />
        <Stat
          label="Já recebido"
          value={formatBRL(received)}
          hint={s.unpaid.orders ? `falta receber ${formatBRL(s.unpaid.totalCents)} (${s.unpaid.orders} pedido(s))` : 'tudo recebido'}
        />
      </div>
      {diff != null && (
        <p className={`rounded-lg px-3 py-2 text-sm ${diff === 0 ? 'bg-emerald-50 text-emerald-900' : diff > 0 ? 'bg-sky-50 text-sky-900' : 'bg-red-50 text-red-800'}`}>
          Contado na gaveta: <strong>{formatBRL(counted!)}</strong> ·{' '}
          {diff === 0 ? 'bateu certinho' : diff > 0 ? `sobrou ${formatBRL(diff)}` : `faltou ${formatBRL(-diff)}`}
        </p>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-xl p-3 ring-1 ring-zinc-200">
          <h3 className="mb-1 text-sm font-semibold text-zinc-700">Onde está o dinheiro</h3>
          {money.parts.map((p) => (
            <Row
              key={p.key}
              label={
                <>
                  {p.label || paymentLabel(p.paymentMethod)}
                  {p.orders > 0 && <span className="text-xs text-zinc-500"> · {p.orders} pedido(s)</span>}
                </>
              }
              value={p.cents}
            />
          ))}
          <Row label="Total do caixa" value={money.totalCents} strong />
          {money.tabSoldCents > 0 && (
            <p className="mt-2 text-xs text-zinc-500">Vendido no fiado: {formatBRL(money.tabSoldCents)}. Fica fora deste total e entra no caixa do dia em que a pessoa pagar.</p>
          )}
          {s.unpaid.orders > 0 && (
            <p className="mt-2 text-xs text-zinc-500">
              Ainda não recebido: {formatBRL(s.unpaid.totalCents)} de {s.unpaid.orders} pedido(s) {money.tabSoldCents > 0 ? '(contando o fiado em aberto)' : '(já está nas linhas acima)'}.
            </p>
          )}
        </div>
        <Split
          label="Faturamento por plataforma"
          total={s.salesCents}
          rows={s.byChannel.map((c) => ({ key: c.channel, label: channelName(c.channel), orders: c.orders, totalCents: c.totalCents }))}
        />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-xl bg-zinc-50 p-3">
          <h3 className="mb-1 text-sm font-semibold text-zinc-700">Como chegamos no faturamento</h3>
          {hasParts ? (
            <>
              <Row label="Produtos vendidos" value={s.itemsCents ?? 0} />
              {(s.deliveryFeeCents ?? 0) > 0 && <Row label="Taxas de entrega" value={s.deliveryFeeCents ?? 0} sign="+" />}
              {(s.serviceFeeCents ?? 0) > 0 && <Row label="Taxa de serviço (garçons)" value={s.serviceFeeCents ?? 0} sign="+" />}
              {(s.extraFeeCents ?? 0) > 0 && <Row label="Taxas extras" value={s.extraFeeCents ?? 0} sign="+" />}
              {(s.discountCents ?? 0) > 0 && <Row label="Descontos e cupons" value={s.discountCents ?? 0} sign="−" />}
            </>
          ) : null}
          <Row label="Faturamento" value={s.salesCents} strong />
          <div className="mt-2 flex flex-col gap-0.5 text-xs text-zinc-500">
            {s.unpaid.orders > 0 && (
              <span>
                Falta receber {formatBRL(s.unpaid.totalCents)} de {s.unpaid.orders} pedido(s) marcados como não pagos.
              </span>
            )}
            {(s.earlyOrders ?? 0) > 0 && <span>Inclui {s.earlyOrders} pedido(s) de hoje feitos antes de abrir o caixa.</span>}
            {s.inProgress > 0 && <span>{s.inProgress} pedido(s) ainda em andamento (já contam no faturamento).</span>}
            {s.cancelled.orders > 0 && (
              <span>
                Cancelados, fora da conta: {s.cancelled.orders} pedido(s), {formatBRL(s.cancelled.totalCents)}.
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-zinc-50 p-3">
          <h3 className="mb-1 text-sm font-semibold text-zinc-700">Dinheiro na gaveta</h3>
          <Row label="Fundo de troco (abertura)" value={s.openingCents} />
          <Row label="Vendas em dinheiro" value={s.cashSalesCents} sign="+" />
          {(s.cashUnpaidCents ?? 0) > 0 && <Row label="dessas, ainda não pagas (com entregador ou na mesa)" value={s.cashUnpaidCents ?? 0} muted />}
          {s.depositsCents > 0 && <Row label="Reforços" value={s.depositsCents} sign="+" />}
          {cats.filter((x) => x.kind === 'deposit').map((x) => (
            <Row key={x.kind + x.category} label={`${CATEGORY_LABEL[x.category]} (${x.count})`} value={x.cents} muted />
          ))}
          {s.withdrawalsCents > 0 && <Row label="Sangrias" value={s.withdrawalsCents} sign="−" />}
          {cats.filter((x) => x.kind === 'withdrawal').map((x) => (
            <Row key={x.kind + x.category} label={`${CATEGORY_LABEL[x.category]} (${x.count})`} value={x.cents} muted />
          ))}
          <Row label="Esperado na gaveta" value={s.expectedCashCents} strong />
          {diff != null && <Row label={diff === 0 ? 'Contado (bateu)' : diff > 0 ? 'Contado (sobrou)' : 'Contado (faltou)'} value={counted!} />}
          <p className="mt-2 text-xs text-zinc-500">Pix, cartão e pagamentos nos apps não passam pela gaveta.</p>
        </div>
      </div>

      <TabReceived list={money.received} />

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
              {m.waiterName ? `: ${m.waiterName}` : ''}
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
          {/* fiado recebido se estorna na conta da pessoa */}
          {onRemove && m.category !== 'tab' && (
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
                className={`rounded-full px-3 py-1 text-sm ${tab === id ? 'bg-selected text-selected-contrast' : 'text-zinc-600 hover:bg-zinc-100'}`}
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
        <CashHistory storeId={storeId} storeName={stores.find((x) => x.id === storeId)?.name ?? ''} />
      ) : !cash ? (
        <p className="text-zinc-500">Carregando…</p>
      ) : !reg ? (
        <Card title="Caixa fechado">
          <div className="flex max-w-md flex-col gap-3">
            <p className="text-sm text-zinc-600">
              Abra o caixa para começar o expediente. Entram na conta dele os pedidos feitos com o caixa aberto e os de hoje que chegaram antes da abertura.
            </p>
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
            <Card
              title="Resumo do caixa"
              actions={
                <Button variant="ghost" onClick={() => printCash(stores.find((x) => x.id === storeId)?.name ?? '', reg, cash.summary!, cash.movements ?? [])}>
                  <Printer aria-hidden className="h-4 w-4" strokeWidth={1.75} />
                  Imprimir
                </Button>
              }
            >
              <SummaryView s={cash.summary} movements={cash.movements} />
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
  const [waiterId, setWaiterId] = useState('');
  const [waiters, setWaiters] = useState<{ id: string; name: string }[]>([]);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (kind !== 'withdrawal') return;
    api<Courier[]>('/couriers')
      .then((list) => setCouriers(list.filter((c) => c.isActive !== false)))
      .catch(() => setCouriers([]));
    // "Garçom" só aparece na loja que usa garçons (com garçom cadastrado)
    api<{ id: string; name: string }[]>(`/stores/${storeId}/waiters`)
      .then(setWaiters)
      .catch(() => setWaiters([]));
  }, [kind, storeId]);
  const categories = CATEGORIES[kind].filter((c) => c !== 'waiter' || waiters.length > 0);

  async function save() {
    const cents = amount ? parseBRL(amount) : 0;
    if (cents <= 0) return setError('Informe o valor');
    setBusy(true);
    try {
      await api(`/stores/${storeId}/cash/movements`, {
        method: 'POST',
        json: { kind, category, amountCents: cents, description: description || undefined, courierId: category === 'courier' && courierId ? courierId : undefined,
          waiterId: category === 'waiter' && waiterId ? waiterId : undefined,
        },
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
            {categories.map((c) => (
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
        {category === 'waiter' && (
          <>
            <Field label="Garçom">
              <Select value={waiterId} onChange={(e) => setWaiterId(e.target.value)}>
                <option value="">Escolha…</option>
                {waiters.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </Field>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Para pagar o acerto do garçom, prefira o menu Garçons → Pagar, marcando &quot;pago com dinheiro do caixa&quot;: a sangria entra aqui sozinha e os pedidos dele ficam
              como pagos. Use esta opção só para vale ou adiantamento.
            </p>
          </>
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
            <p className="text-xs text-zinc-500">Faturamento do caixa</p>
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
