'use client';

import { X } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Field, Input, Modal, Select } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL } from '@/lib/api';
import { PAYMENT_LABEL, RECEIVE_METHODS, clock, partsText, receivedCents, type OrderDetail, type ReceiveMethod } from '@/lib/orders';

/**
 * Pagamento por conta: alguém da mesa vai embora e paga a sua parte; a conta continua aberta e mostra quanto falta.
 * Mostra também a entrada para receber tudo em mais de uma forma.
 */
export function PaymentParts({
  order,
  editable,
  onReceiveSplit,
  onChanged,
}: {
  order: OrderDetail;
  editable: boolean;
  onReceiveSplit: () => void;
  onChanged: (o: OrderDetail) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState('');
  const [error, setError] = useState('');
  const open = !order.isPaid && order.paymentMethod !== 'tab' && order.status !== 'cancelled';
  const parts = order.paymentParts ?? [];
  if (!open) return null;
  const left = order.totalCents - receivedCents(order);
  const byPart = order.type !== 'delivery' && !order.fromPlatform && order.status !== 'completed';

  async function remove(id: string) {
    setRemoving(id);
    setError('');
    try {
      onChanged(await api<OrderDetail>(`/orders/${order.id}/payments/${id}`, { method: 'DELETE', notify: 'Pagamento tirado da conta' }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRemoving('');
    }
  }

  return (
    <>
      {parts.length > 0 && (
        <div className="mt-1 border-t border-zinc-200 pt-2">
          <h3 className="text-xs font-semibold text-zinc-700">Já recebido</h3>
          <ul className="mt-1 flex flex-col gap-1">
            {parts.map((p, i) => (
              <li key={p.id ?? i} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 break-words">
                  {partsText([p])}
                  {p.at && <span className="text-xs text-zinc-600"> · {clock(p.at)}</span>}
                </span>
                {editable && byPart && p.id && (
                  <button
                    type="button"
                    disabled={!!removing}
                    aria-label={`Tirar o pagamento ${partsText([p])}`}
                    title="Lançado errado? Tirar"
                    onClick={() => remove(p.id!)}
                    className="rounded-md p-1 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900 disabled:opacity-50"
                  >
                    <X aria-hidden className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-1 flex justify-between font-semibold">
            <span>Falta receber</span>
            <span>{formatBRL(left)}</span>
          </p>
        </div>
      )}
      <Alert>{error}</Alert>
      {editable && (
        <div className="mt-1 flex flex-wrap justify-end gap-x-4 gap-y-1 text-xs font-medium text-zinc-700">
          {byPart && left > 0 && (
            <button type="button" onClick={() => setAdding(true)} className="underline underline-offset-2 hover:text-zinc-950">
              Receber só uma parte
            </button>
          )}
          {left > 0 && (
            <button type="button" onClick={onReceiveSplit} className="underline underline-offset-2 hover:text-zinc-950">
              Receber em mais de uma forma
            </button>
          )}
        </div>
      )}
      {adding && (
        <ReceivePartModal
          order={order}
          leftCents={left}
          onClose={() => setAdding(false)}
          onPaid={(o) => {
            setAdding(false);
            onChanged(o);
          }}
        />
      )}
    </>
  );
}

function ReceivePartModal({ order, leftCents, onClose, onPaid }: { order: OrderDetail; leftCents: number; onClose: () => void; onPaid: (o: OrderDetail) => void }) {
  const [name, setName] = useState('');
  // mesa com as pessoas informadas: já divide o que falta entre quem ainda não pagou
  const waiting = (order.people ?? 0) - (order.paymentParts?.length ?? 0);
  const [people, setPeople] = useState(waiting > 1 ? String(waiting) : '');
  const [value, setValue] = useState(waiting > 1 ? centsToInput(Math.ceil(leftCents / waiting)) : '');
  const [method, setMethod] = useState<ReceiveMethod | ''>('');
  const [given, setGiven] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cents = parseBRL(value);
  const after = leftCents - cents;
  const back = parseBRL(given) - cents;

  /** divide o que falta: o arredondamento sobra para os últimos */
  function splitBy(v: string) {
    const n = v.replace(/\D/g, '').slice(0, 2);
    setPeople(n);
    if (Number(n) > 0) setValue(centsToInput(Math.ceil(leftCents / Number(n))));
  }

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      onPaid(await api<OrderDetail>(`/orders/${order.id}/payments`, { method: 'POST', json: { method, cents, ...(name.trim() ? { name: name.trim() } : {}) }, notify: 'Parte recebida' }));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Receber uma parte · Pedido #${order.number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button disabled={busy || !method || !(cents > 0) || after < 0} onClick={confirm}>
            {busy ? 'Salvando…' : cents > 0 && after >= 0 ? `Receber ${formatBRL(cents)}` : 'Receber'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-zinc-700">
          Falta receber <strong>{formatBRL(leftCents)}</strong>. A conta continua aberta para os outros.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Dividir por quantas pessoas?" hint="Opcional: só preenche o valor.">
            <Input inputMode="numeric" placeholder="Ex.: 4" value={people} onChange={(e) => splitBy(e.target.value)} />
          </Field>
          <Field label="Valor desta parte (R$)">
            <Input
              inputMode="decimal"
              placeholder="0,00"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setPeople('');
              }}
            />
          </Field>
        </div>
        {cents > 0 && (
          <p role="status" className={`font-medium ${after < 0 ? 'text-amber-800' : 'text-zinc-800'}`}>
            {after < 0 ? `Passou ${formatBRL(-after)} do que falta` : after === 0 ? 'Fecha a conta: o pedido fica pago' : `Depois desta parte, faltam ${formatBRL(after)}`}
          </p>
        )}
        <Field label="Como pagou?">
          <Select value={method} onChange={(e) => setMethod(e.target.value as ReceiveMethod)}>
            <option value="">Escolha…</option>
            {RECEIVE_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_LABEL[m]}
              </option>
            ))}
          </Select>
        </Field>
        {method === 'cash' && cents > 0 && (
          <Field label="Quanto entregou em dinheiro? (R$)" hint="Opcional: só para calcular o troco.">
            <Input inputMode="decimal" placeholder="0,00" value={given} onChange={(e) => setGiven(e.target.value)} />
          </Field>
        )}
        {method === 'cash' && cents > 0 && given.trim() && (
          <p role="status" className={`font-semibold ${back < 0 ? 'text-amber-800' : 'text-emerald-800'}`}>
            {back < 0 ? `Faltam ${formatBRL(-back)}` : `Troco: ${formatBRL(back)}`}
          </p>
        )}
        <Field label="Quem pagou?" hint="Opcional: ajuda a lembrar quem já acertou.">
          <Input value={name} maxLength={40} placeholder="Ex.: João" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
