'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Field, Input, Modal, Select } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL } from '@/lib/api';
import { notify } from '@/lib/notify';
import { when, type CurrentCash } from '@/lib/cash';
import { TAB_METHOD_LABEL, TAB_MONEY, chargeLabel, type CustomerKind, type TabMethod, type TabOrder, type TabPayment } from '@/lib/customers';

const METHODS: TabMethod[] = ['cash', 'pix', 'credit_card', 'debit_card', 'payroll', 'other'];

/** Receber o fiado de uma pessoa: tudo, alguns pedidos ou só uma parte. O dinheiro entra no caixa aberto agora. */
export function ReceiveTabModal({
  storeId,
  person,
  orders,
  onClose,
  onDone,
}: {
  storeId: string;
  person: { customerId: string; name: string; kind: CustomerKind };
  orders: TabOrder[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set(orders.map((o) => o.id)));
  const [method, setMethod] = useState<TabMethod>(person.kind === 'employee' ? 'payroll' : 'cash');
  /** null = o total dos itens marcados */
  const [amount, setAmount] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cashClosed, setCashClosed] = useState(false);
  useEffect(() => {
    api<CurrentCash>(`/stores/${storeId}/cash/current`)
      .then((c) => setCashClosed(!c.register))
      .catch(() => {});
  }, [storeId]);

  const total = orders.filter((o) => picked.has(o.id)).reduce((n, o) => n + o.openCents, 0);
  const cents = amount === null ? total : amount.trim() ? parseBRL(amount) : 0;

  function toggle(id: string) {
    setAmount(null);
    setPicked((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }

  async function save() {
    if (!picked.size) return setError('Escolha pelo menos um item');
    if (cents <= 0) return setError('Informe o valor recebido');
    if (cents > total) return setError(`O valor é maior que o total marcado (${formatBRL(total)})`);
    setBusy(true);
    setError('');
    try {
      await api(`/stores/${storeId}/tabs/receive`, {
        method: 'POST',
        notify: false,
        json: {
          customerId: person.customerId,
          amountCents: cents,
          method,
          ...(picked.size < orders.length ? { orderIds: [...picked] } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        },
      });
      const left = orders.reduce((n, o) => n + o.openCents, 0) - cents;
      notify.success(`${person.name}: ${formatBRL(cents)} ${TAB_MONEY.includes(method) ? 'recebido' : 'descontado do salário'}`, left > 0 ? `Ainda deve ${formatBRL(left)}.` : 'Conta quitada.');
      onDone();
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
          <Button onClick={save} disabled={busy || !picked.size || cents <= 0}>
            {busy ? 'Registrando…' : `Receber ${formatBRL(cents)}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <div className="flex max-h-64 flex-col gap-1.5 overflow-y-auto rounded-xl bg-zinc-50 p-3">
          {orders.map((o) => (
            <div key={o.id} className="flex items-center gap-2">
              <Checkbox label={o.type === 'order' ? `#${o.number} · ${when(o.placedAt)}` : `${chargeLabel(o)} · ${new Date(o.placedAt).toLocaleDateString('pt-BR')}`} checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
              <span className="ml-auto text-right tabular-nums">
                {formatBRL(o.openCents)}
                {o.openCents < o.totalCents && <span className="block text-xs text-zinc-500">resta de {formatBRL(o.totalCents)}</span>}
              </span>
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Como pagou">
            <Select value={method} onChange={(e) => setMethod(e.target.value as TabMethod)}>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {TAB_METHOD_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Valor recebido (R$)"
            hint={cents > 0 && cents < total ? `Parte da conta: quita o mais antigo primeiro. Restam ${formatBRL(total - cents)}.` : 'Pagou só uma parte? Mude o valor.'}
          >
            <Input inputMode="decimal" value={amount ?? (total ? centsToInput(total) : '')} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
          </Field>
        </div>
        <p className="text-xs text-zinc-600">
          {!TAB_MONEY.includes(method)
            ? 'Quita a conta sem entrar dinheiro no caixa.'
            : cashClosed
              ? 'O caixa está fechado. Abra o caixa antes: o valor entra no caixa de hoje.'
              : `Entra no caixa aberto agora${method === 'cash' ? ', na gaveta, como reforço “Fiado recebido”' : ''}.`}
          {person.kind === 'courier' && ' Para descontar das entregas, use Entregadores → Acerto.'}
        </p>
        <Field label="Observação (opcional)">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} placeholder="ex.: folha de dezembro" />
        </Field>
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

/** Recebimentos, com estorno do que foi lançado errado. */
export function TabPaymentList({ storeId, list, showName, onUndone }: { storeId: string; list: TabPayment[]; showName?: boolean; onUndone: () => void }) {
  const [error, setError] = useState('');

  async function undo(p: TabPayment) {
    if (!confirm(`Estornar ${formatBRL(p.amountCents)} de ${p.name}? A dívida volta a ficar em aberto${TAB_MONEY.includes(p.method) ? ' e o valor sai do caixa' : ''}.`)) return;
    try {
      await api(`/stores/${storeId}/tabs/payments/${p.id}`, { method: 'DELETE', notify: 'Recebimento estornado' });
      setError('');
      onUndone();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <Alert>{error}</Alert>
      <ul className="divide-y divide-zinc-100 text-sm">
        {list.map((p) => {
          const locked = p.fromCourier || (p.registerClosed && TAB_MONEY.includes(p.method));
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
              <div className="min-w-44 flex-1">
                <div className="font-medium">{showName ? p.name : TAB_METHOD_LABEL[p.method]}</div>
                <div className="text-xs text-zinc-500">
                  {when(p.createdAt)}
                  {showName ? ` · ${TAB_METHOD_LABEL[p.method]}` : ''}
                  {p.orders?.length || p.charges?.length ? ` · ${[...(p.orders ?? []).map((o) => `#${o.number}`), ...(p.charges ?? []).map(chargeLabel)].join(', ')}` : ''}
                  {p.createdByName ? ` · ${p.createdByName}` : ''}
                  {p.notes ? ` · ${p.notes}` : ''}
                </div>
              </div>
              <span className="font-semibold tabular-nums">{formatBRL(p.amountCents)}</span>
              {locked ? (
                <span className="w-24 text-right text-xs text-zinc-500">{p.fromCourier ? 'no acerto' : 'caixa fechado'}</span>
              ) : (
                <Button variant="danger" className="py-1" onClick={() => undo(p)}>
                  Estornar
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
