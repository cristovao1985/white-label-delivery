'use client';

import { useCallback, useEffect, useState } from 'react';
import { DateRange, localToday } from '@/components/date-range';
import { Alert, Button, Card, Checkbox, Field, Input, Modal, Select, Textarea } from '@/components/ui';
import { api, formatBRL, parseBRL, type StoreSummary } from '@/lib/api';
import { when } from '@/lib/cash';
import { formatPhone } from '@/lib/orders';
import { addDays, shortDay } from '@/lib/reports';
import { pct, type Waiter, type WaiterReport } from '@/lib/waiters';

const PRESETS = [
  { id: 'hoje', label: 'Hoje' },
  { id: 'ontem', label: 'Ontem' },
  { id: '7', label: '7 dias' },
  { id: 'mes', label: 'Este mês' },
  { id: 'periodo', label: 'Período' },
] as const;
type Preset = (typeof PRESETS)[number]['id'];

function rangeOf(p: Preset, today: string): [string, string] {
  if (p === 'hoje') return [today, today];
  if (p === 'ontem') return [addDays(today, -1), addDays(today, -1)];
  if (p === '7') return [addDays(today, -6), today];
  return [`${today.slice(0, 8)}01`, today];
}

const periodLabel = (a: string, b: string) => (a === b ? shortDay(a) : `${shortDay(a)} a ${shortDay(b)}`);

function Box({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ring-1 ${strong ? 'bg-amber-50 ring-amber-200' : 'bg-white ring-zinc-200'}`}>
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-zinc-400">{hint}</p>}
    </div>
  );
}

/** Garçons da loja: acerto por período (pagar) e cadastro. Gerente e dono. */
export function WaitersView({ stores }: { stores: StoreSummary[] }) {
  const [storeId, setStoreId] = useState(stores[0].id);
  const [tab, setTab] = useState<'acerto' | 'cadastro'>('acerto');
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Garçons</h1>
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
              ['acerto', 'Acerto'],
              ['cadastro', 'Cadastro'],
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
      </header>
      {tab === 'acerto' ? <Settlement key={storeId} storeId={storeId} /> : <Registry key={storeId} storeId={storeId} />}
    </div>
  );
}

// ---------------------------------------------------------------- acerto

function Settlement({ storeId }: { storeId: string }) {
  const today = localToday();
  const [preset, setPreset] = useState<Preset>('hoje');
  const [range, setRange] = useState<[string, string]>(() => rangeOf('hoje', today));
  const [data, setData] = useState<WaiterReport | null>(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState<WaiterReport['waiters'][number] | null>(null);
  const [done, setDone] = useState('');

  const load = useCallback(
    () =>
      api<WaiterReport>(`/stores/${storeId}/waiters/report?from=${range[0]}&to=${range[1]}`)
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [storeId, range],
  );
  useEffect(() => {
    load();
  }, [load]);

  function pick(p: Preset) {
    setPreset(p);
    setDone('');
    if (p !== 'periodo') setRange(rangeOf(p, today));
  }

  const t = data?.totals;
  const feeMode = data?.payMode === 'service_fee';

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
      {done && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{done}</p>}
      {!data && !error && <p className="text-zinc-500">Carregando…</p>}

      {data && t && (
        <>
          <p className="-mt-1 text-sm text-zinc-500">
            {periodLabel(data.from, data.to)} · conta o pedido concluído, pelo dia em que foi feito ·{' '}
            {feeMode ? `o garçom recebe a taxa de serviço${data.serviceFeePercent ? ` (${pct(data.serviceFeePercent)})` : ''}` : 'o garçom recebe comissão sobre as vendas dele'}
          </p>
          {feeMode && data.serviceFeePercent == null && (
            <Alert>A loja paga o garçom pela taxa de serviço, mas não cobra taxa. Ligue a taxa em Lojas → Dados, ou mude para comissão.</Alert>
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Box label="Vendas com garçom" value={formatBRL(t.salesCents)} hint={`${t.orders} pedido(s), itens com desconto`} />
            <Box label="Taxa de serviço cobrada" value={formatBRL(t.serviceFeeCents)} />
            <Box label="A pagar" value={formatBRL(t.pendingCents)} hint="ainda não acertado" strong={t.pendingCents > 0} />
            <Box label="Pago no período" value={formatBRL(t.paidCents)} hint={`${data.payments.length} pagamento(s)`} />
          </div>

          <Card title="Por garçom">
            {data.waiters.length === 0 ? (
              <p className="text-sm text-zinc-500">Nenhum garçom. Cadastre na aba Cadastro.</p>
            ) : (
              <div className="-mx-2 overflow-x-auto">
                <table className="w-full min-w-[620px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-zinc-500">
                      <th className="px-2 py-1 font-medium">Garçom</th>
                      <th className="px-2 py-1 text-right font-medium">Pedidos</th>
                      <th className="px-2 py-1 text-right font-medium">Vendas</th>
                      <th className="px-2 py-1 text-right font-medium">Taxa de serviço</th>
                      <th className="px-2 py-1 text-right font-medium">A pagar</th>
                      <th className="px-2 py-1 font-medium" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {data.waiters.map((w) => (
                      <tr key={w.waiterId}>
                        <td className="px-2 py-2">
                          <span className="font-medium">{w.name}</span>
                          {!feeMode && <span className="text-xs text-zinc-500"> · {pct(w.commissionPercent)}</span>}
                          {!w.isActive && <span className="ml-1 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-500">inativo</span>}
                        </td>
                        <td className="px-2 py-2 text-right tabular-nums">{w.orders}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatBRL(w.salesCents)}</td>
                        <td className="px-2 py-2 text-right tabular-nums">{formatBRL(w.serviceFeeCents)}</td>
                        <td className="px-2 py-2 text-right font-semibold tabular-nums">
                          {w.pending.amountCents > 0 ? formatBRL(w.pending.amountCents) : <span className="text-xs font-normal text-emerald-700">{w.orders ? 'acertado' : '—'}</span>}
                        </td>
                        <td className="px-2 py-2 text-right">
                          {(w.pending.orders > 0 || w.isActive) && (
                            <Button variant={w.pending.amountCents > 0 ? 'primary' : 'ghost'} className="px-3! py-1!" onClick={() => setPaying(w)}>
                              Pagar
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Pagamentos do período">
            {data.payments.length === 0 ? (
              <p className="text-sm text-zinc-500">Nenhum pagamento registrado.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm">
                {data.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
                    <span className="font-medium">{p.waiterName}</span>
                    <span className="text-zinc-500">
                      {periodLabel(p.periodStart, p.periodEnd)} · {p.orders} pedido(s)
                      {p.adjustmentCents ? ` · ${p.adjustmentCents > 0 ? 'bônus' : 'desconto'} ${formatBRL(Math.abs(p.adjustmentCents))}` : ''}
                      {p.fromCash ? ' · saiu do caixa' : ''}
                    </span>
                    <span className="ml-auto font-semibold tabular-nums">{formatBRL(p.totalCents)}</span>
                    <span className="w-full text-xs text-zinc-400">
                      pago {when(p.paidAt)}
                      {p.paidByName ? ` por ${p.paidByName}` : ''}
                      {p.notes ? ` · ${p.notes}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      {paying && data && (
        <PayModal
          storeId={storeId}
          from={data.from}
          to={data.to}
          feeMode={feeMode}
          waiter={paying}
          onClose={() => setPaying(null)}
          onPaid={(msg) => {
            setPaying(null);
            setDone(msg);
            load();
          }}
        />
      )}
    </div>
  );
}

function PayModal({
  storeId,
  from,
  to,
  feeMode,
  waiter,
  onClose,
  onPaid,
}: {
  storeId: string;
  from: string;
  to: string;
  feeMode: boolean;
  waiter: WaiterReport['waiters'][number];
  onClose: () => void;
  onPaid: (msg: string) => void;
}) {
  const [adjKind, setAdjKind] = useState<'bonus' | 'discount'>('bonus');
  const [adj, setAdj] = useState('');
  const [notes, setNotes] = useState('');
  const [fromCash, setFromCash] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const p = waiter.pending;
  const adjCents = (adj ? parseBRL(adj) : 0) * (adjKind === 'discount' ? -1 : 1);
  const total = p.amountCents + adjCents;

  async function pay() {
    if (total < 0) return setError('O desconto é maior que o valor a pagar');
    if (!p.orders && !adjCents) return setError('Nada pendente para este garçom no período');
    setBusy(true);
    try {
      const r = await api<{ totalCents: number; fromCash: boolean }>(`/stores/${storeId}/waiters/${waiter.waiterId}/payments`, {
        method: 'POST',
        json: { from, to, adjustmentCents: adjCents || undefined, notes: notes || undefined, fromCash },
      });
      onPaid(`${waiter.name}: ${formatBRL(r.totalCents)} pago${r.fromCash ? ', com a sangria lançada no caixa' : ''}.`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Pagar ${waiter.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={pay} disabled={busy}>
            Pagar {formatBRL(Math.max(total, 0))}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm">
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-col gap-1 rounded-xl bg-zinc-50 p-3">
          <p className="text-zinc-500">{periodLabel(from, to)} · ainda não acertado</p>
          <div className="flex justify-between">
            <span>{p.orders} pedido(s) · vendas</span>
            <span className="tabular-nums">{formatBRL(p.salesCents)}</span>
          </div>
          <div className="flex justify-between">
            <span>{feeMode ? 'Taxa de serviço dos pedidos' : `Comissão de ${pct(waiter.commissionPercent)}`}</span>
            <span className="font-medium tabular-nums">{formatBRL(p.amountCents)}</span>
          </div>
          {adjCents !== 0 && (
            <div className="flex justify-between">
              <span>{adjCents > 0 ? 'Bônus' : 'Desconto'}</span>
              <span className="tabular-nums">
                {adjCents > 0 ? '+' : '−'} {formatBRL(Math.abs(adjCents))}
              </span>
            </div>
          )}
          <div className="flex justify-between border-t border-zinc-200 pt-1 font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{formatBRL(total)}</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ajuste">
            <Select value={adjKind} onChange={(e) => setAdjKind(e.target.value as 'bonus' | 'discount')}>
              <option value="bonus">Bônus (+)</option>
              <option value="discount">Desconto, vale (−)</option>
            </Select>
          </Field>
          <Field label="Valor do ajuste (R$)">
            <Input inputMode="decimal" value={adj} onChange={(e) => setAdj(e.target.value)} placeholder="0,00" />
          </Field>
        </div>
        <Field label="Observação (opcional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
        </Field>
        <div className="flex flex-col gap-1">
          <Checkbox label="Pago com dinheiro do caixa" checked={fromCash} onChange={(e) => setFromCash(e.target.checked)} />
          <span className="pl-6 text-xs text-zinc-500">Lança a sangria no caixa aberto da loja. Desmarque se pagou por Pix ou de outro jeito.</span>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- cadastro

function Registry({ storeId }: { storeId: string }) {
  const [list, setList] = useState<Waiter[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Waiter | 'new' | null>(null);

  const load = useCallback(
    () =>
      api<Waiter[]>(`/stores/${storeId}/waiters?all=1`)
        .then((l) => {
          setList(l);
          setError('');
        })
        .catch((e) => setError(e.message)),
    [storeId],
  );
  useEffect(() => {
    load();
  }, [load]);

  async function toggle(w: Waiter) {
    try {
      await api(`/stores/${storeId}/waiters/${w.id}`, { method: 'PATCH', json: { isActive: !w.isActive } });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Card title="Garçons da loja" actions={<Button onClick={() => setEditing('new')}>Novo garçom</Button>}>
      <div className="flex flex-col gap-3">
        {error && <Alert>{error}</Alert>}
        {!list && !error && <p className="text-zinc-500">Carregando…</p>}
        {list?.length === 0 && <p className="text-sm text-zinc-500">Nenhum garçom cadastrado ainda.</p>}
        {list && list.length > 0 && (
          <ul className="divide-y divide-zinc-100 text-sm">
            {list.map((w) => (
              <li key={w.id} className={`flex flex-wrap items-center gap-3 py-2 ${w.isActive ? '' : 'opacity-60'}`}>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {w.name}
                    {!w.isActive && <span className="ml-2 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-normal text-zinc-500">inativo</span>}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {w.phone ? formatPhone(w.phone) : 'sem telefone'} · comissão {pct(w.commissionPercent)}
                  </p>
                </div>
                <Button variant="ghost" className="px-3! py-1!" onClick={() => setEditing(w)}>
                  Editar
                </Button>
                <Button variant="ghost" className="px-3! py-1!" onClick={() => toggle(w)}>
                  {w.isActive ? 'Desativar' : 'Reativar'}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-zinc-500">
          Garçom desativado some da lista do Novo pedido, mas continua no acerto dos pedidos que já atendeu. A comissão só vale quando a loja paga por comissão
          (Lojas → Dados).
        </p>
      </div>
      {editing && (
        <WaiterModal
          storeId={storeId}
          waiter={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </Card>
  );
}

function WaiterModal({ storeId, waiter, onClose, onSaved }: { storeId: string; waiter: Waiter | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(waiter?.name ?? '');
  const [phone, setPhone] = useState(waiter?.phone ? formatPhone(waiter.phone) : '');
  const [commission, setCommission] = useState(String(waiter?.commissionPercent ?? 10).replace('.', ','));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    const digits = phone.replace(/\D/g, '');
    const percent = Number(commission.replace(',', '.'));
    if (!name.trim()) return setError('Informe o nome');
    if (digits && (digits.length < 10 || digits.length > 13)) return setError('Telefone com DDD');
    if (!(percent >= 0 && percent <= 50)) return setError('Comissão entre 0 e 50%');
    setBusy(true);
    try {
      const json = { name: name.trim(), phone: digits || null, commissionPercent: Math.round(percent * 100) / 100 };
      if (waiter) await api(`/stores/${storeId}/waiters/${waiter.id}`, { method: 'PATCH', json });
      else await api(`/stores/${storeId}/waiters`, { method: 'POST', json });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={waiter ? 'Editar garçom' : 'Novo garçom'}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save} disabled={busy}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error && <Alert>{error}</Alert>}
        <Field label="Nome">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        </Field>
        <Field label="WhatsApp (opcional)">
          <Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 90000-0000" />
        </Field>
        <Field label="Comissão (%)" hint="Usada quando a loja paga o garçom por comissão sobre as vendas.">
          <Input inputMode="decimal" value={commission} onChange={(e) => setCommission(e.target.value)} className="w-24" />
        </Field>
      </div>
    </Modal>
  );
}
