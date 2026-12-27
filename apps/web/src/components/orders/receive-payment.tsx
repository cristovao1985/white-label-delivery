'use client';

import { Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Alert, Button, Field, Input, Modal, Select } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL, type Store } from '@/lib/api';
import { hasOwner, TabOff, TabOwnerField, type TabOwner } from './tab-option';
import { PAYMENT_LABEL, RECEIVE_METHODS, receivedCents, type OrderDetail, type PaymentPart, type ReceiveMethod } from '@/lib/orders';

/** nome que o sistema põe quando o pedido não tem cliente */
const PLACEHOLDER = /^(Mesa |Consumo no balcão|Retirada no balcão)/;

interface Part {
  key: number;
  method: ReceiveMethod | '';
  value: string;
}
const twoParts = (first: ReceiveMethod | 'tab' | ''): Part[] => [
  { key: 1, method: first === 'tab' ? '' : first, value: '' },
  { key: 2, method: '', value: '' },
];

/**
 * "Receber pagamento": pedido só é concluído com a forma definida e pago.
 * Abre quando alguém tenta concluir um pedido ainda a receber.
 */
export function ReceivePaymentModal({
  order,
  storeId,
  startSplit = false,
  completes = true,
  onPaid,
  onClose,
}: {
  order: { id: string; number: number; totalCents: number; paymentMethod: string | null; isPaid?: boolean; paymentParts?: PaymentPart[] | null; customerName: string; customerPhone: string | null };
  storeId: string;
  /** já abre dividindo em mais de uma forma */
  startSplit?: boolean;
  /** ao receber, o pedido é concluído */
  completes?: boolean;
  onPaid: (o: OrderDetail) => void;
  onClose: () => void;
}) {
  const current = RECEIVE_METHODS.includes(order.paymentMethod as ReceiveMethod) ? (order.paymentMethod as ReceiveMethod) : '';
  const [method, setMethod] = useState<ReceiveMethod | 'tab' | ''>(current);
  // "paga depois": vai para a conta de alguém
  const [store, setStore] = useState<Store | null>(null);
  const [owner, setOwner] = useState<TabOwner>(PLACEHOLDER.test(order.customerName) ? { name: '' } : { name: order.customerName, confirmed: !!order.customerPhone });
  useEffect(() => {
    api<Store>(`/stores/${storeId}`)
      .then(setStore)
      .catch(() => {});
  }, [storeId]);
  /** dinheiro que o cliente entregou, só para a conta do troco */
  const [given, setGiven] = useState('');
  /** parte da conta que já entrou: aqui só se recebe o que falta */
  const already = receivedCents(order);
  const due = order.totalCents - already;
  /** mais de uma forma; duas pessoas pagando do mesmo jeito também são duas partes */
  const [split, setSplit] = useState<Part[] | null>(startSplit ? twoParts(current) : null);
  const partsCents = (split ?? []).reduce((n, p) => n + parseBRL(p.value), 0);
  const left = due - partsCents;
  const splitReady = !!split && left === 0 && split.every((p) => p.method && parseBRL(p.value) > 0);
  const cashDue = split ? split.reduce((n, p) => n + (p.method === 'cash' ? parseBRL(p.value) : 0), 0) : method === 'cash' ? due : 0;
  const back = parseBRL(given) - cashDue;

  /** com duas partes, a outra completa o total sozinha */
  function setValue(key: number, value: string) {
    setSplit((list) =>
      list!.map((p) => {
        if (p.key === key) return { ...p, value };
        const rest = due - parseBRL(value);
        return list!.length === 2 ? { ...p, value: value.trim() && rest > 0 ? centsToInput(rest) : '' } : p;
      }),
    );
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    if (split ? !splitReady : !method && due > 0) return setError(split ? 'Escolha a forma e o valor de cada parte até fechar o total' : 'Escolha como o cliente pagou');
    if (!split && method === 'tab' && !hasOwner(owner)) return setError('Escolha na lista quem vai pagar');
    setBusy(true);
    setError('');
    try {
      const o = split
        ? await api<OrderDetail>(`/orders/${order.id}/paid`, { method: 'PUT', json: { isPaid: true, payments: split.map((p) => ({ method: p.method, cents: parseBRL(p.value) })) }, notify: 'Pagamento registrado' })
        : method === 'tab'
          ? await api<OrderDetail>(`/orders/${order.id}/tab`, { method: 'PUT', json: { name: owner.name.trim(), customerId: owner.customerId, courierId: owner.courierId }, notify: 'Pedido colocado no fiado' })
          : await api<OrderDetail>(`/orders/${order.id}/paid`, { method: 'PUT', json: { isPaid: true, ...(method ? { paymentMethod: method } : {}) }, notify: 'Pagamento registrado' });
      onPaid(o);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Receber pagamento · Pedido #${order.number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button disabled={busy || (split ? !splitReady : (!method && due > 0) || (method === 'tab' && (!store?.acceptsTab || !hasOwner(owner))))} onClick={confirm}>
            {busy ? 'Salvando…' : !split && method === 'tab' ? 'Colocar no fiado' : completes ? 'Recebido, concluir' : 'Recebido'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-zinc-700">
          {completes && 'Para concluir, o pedido precisa estar pago ou no fiado. '}Total: <strong>{formatBRL(order.totalCents)}</strong>
          {already > 0 && (
            <>
              . Já recebido: {formatBRL(already)}. Falta: <strong>{formatBRL(due)}</strong>
            </>
          )}
        </p>
        {split ? (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 font-medium text-zinc-800">Quanto em cada forma?</legend>
            {split.map((p, i) => (
              <div key={p.key} className="flex items-center gap-2">
                <Select aria-label={`Forma da parte ${i + 1}`} className="min-w-0 flex-1" value={p.method} onChange={(e) => setSplit(split.map((x) => (x.key === p.key ? { ...x, method: e.target.value as ReceiveMethod } : x)))}>
                  <option value="">Escolha…</option>
                  {RECEIVE_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {PAYMENT_LABEL[m]}
                    </option>
                  ))}
                </Select>
                <Input aria-label={`Valor da parte ${i + 1} em reais`} inputMode="decimal" className="w-28 text-right" placeholder="0,00" value={p.value} onChange={(e) => setValue(p.key, e.target.value)} />
                {split.length > 2 && (
                  <button type="button" aria-label={`Tirar a parte ${i + 1}`} onClick={() => setSplit(split.filter((x) => x.key !== p.key))} className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900">
                    <X aria-hidden className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            <p role="status" className={`text-sm font-medium ${left === 0 ? 'text-emerald-800' : 'text-amber-800'}`}>
              {left === 0 ? 'Fechou o total' : left > 0 ? `Faltam ${formatBRL(left)}` : `Passou ${formatBRL(-left)} do total`}
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {split.length < 10 && (
                <button type="button" onClick={() => setSplit([...split, { key: Math.max(...split.map((p) => p.key)) + 1, method: '', value: left > 0 ? centsToInput(left) : '' }])} className="flex items-center gap-1 font-medium text-zinc-700 hover:text-zinc-950">
                  <Plus aria-hidden className="h-4 w-4" /> Outra parte
                </button>
              )}
              <button type="button" onClick={() => setSplit(null)} className="font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-950">
                Voltar para uma forma só
              </button>
            </div>
          </fieldset>
        ) : (
          <>
        <Field label="Como o cliente pagou?">
          <Select value={method} onChange={(e) => setMethod(e.target.value as ReceiveMethod | 'tab')} autoFocus>
            <option value="">Escolha…</option>
            {RECEIVE_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_LABEL[m]}
              </option>
            ))}
            {!already && <option value="tab">Fiado (paga depois)</option>}
          </Select>
        </Field>
        {due > 1 && method !== 'tab' && (
          <button type="button" onClick={() => setSplit(twoParts(method))} className="self-start font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-950">
            Dividir em mais de uma forma
          </button>
        )}
          </>
        )}
        {cashDue > 0 && (
          <div className="flex flex-col gap-2">
            <Field label="Quanto o cliente entregou em dinheiro? (R$)" hint="Opcional. Só para calcular o troco.">
              <Input inputMode="decimal" value={given} onChange={(e) => setGiven(e.target.value)} placeholder="0,00" />
            </Field>
            {given.trim() !== '' && (
              <p role="status" className={`rounded-xl px-4 py-3 text-base font-semibold ${back < 0 ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
                {back < 0 ? `Faltam ${formatBRL(-back)}` : back ? `Troco: ${formatBRL(back)}` : 'Valor certo, sem troco'}
              </p>
            )}
          </div>
        )}
        {!split && method === 'tab' && store && (store.acceptsTab ? <TabOwnerField storeId={storeId} value={owner} onChange={setOwner} /> : <TabOff storeId={storeId} onTurnedOn={() => setStore({ ...store, acceptsTab: true })} />)}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
