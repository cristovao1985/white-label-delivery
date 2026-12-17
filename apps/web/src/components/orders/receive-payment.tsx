'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Field, Modal, Select } from '@/components/ui';
import { api, formatBRL, type Store } from '@/lib/api';
import { hasOwner, TabOff, TabOwnerField, type TabOwner } from './tab-option';
import { PAYMENT_LABEL, RECEIVE_METHODS, type OrderDetail, type ReceiveMethod } from '@/lib/orders';

/** nome que o sistema põe quando o pedido não tem cliente */
const PLACEHOLDER = /^(Mesa |Consumo no balcão|Retirada no balcão)/;

/**
 * "Receber pagamento": pedido só é concluído com a forma definida e pago.
 * Abre quando alguém tenta concluir um pedido ainda a receber.
 */
export function ReceivePaymentModal({
  order,
  storeId,
  onPaid,
  onClose,
}: {
  order: { id: string; number: number; totalCents: number; paymentMethod: string | null; customerName: string; customerPhone: string | null };
  storeId: string;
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    if (!method) return setError('Escolha como o cliente pagou');
    if (method === 'tab' && !hasOwner(owner)) return setError('Escolha na lista quem vai pagar');
    setBusy(true);
    setError('');
    try {
      const o =
        method === 'tab'
          ? await api<OrderDetail>(`/orders/${order.id}/tab`, { method: 'PUT', json: { name: owner.name.trim(), customerId: owner.customerId, courierId: owner.courierId }, notify: 'Pedido colocado no fiado' })
          : await api<OrderDetail>(`/orders/${order.id}/paid`, { method: 'PUT', json: { isPaid: true, paymentMethod: method }, notify: 'Pagamento registrado' });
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
          <Button disabled={busy || !method || (method === 'tab' && (!store?.acceptsTab || !hasOwner(owner)))} onClick={confirm}>
            {busy ? 'Salvando…' : method === 'tab' ? 'Colocar no fiado' : 'Recebido, concluir'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-zinc-700">
          Para concluir, o pedido precisa estar pago ou no fiado. Total: <strong>{formatBRL(order.totalCents)}</strong>
        </p>
        <Field label="Como o cliente pagou?">
          <Select value={method} onChange={(e) => setMethod(e.target.value as ReceiveMethod | 'tab')} autoFocus>
            <option value="">Escolha…</option>
            {RECEIVE_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_LABEL[m]}
              </option>
            ))}
            <option value="tab">Fiado (paga depois)</option>
          </Select>
        </Field>
        {method === 'tab' && store && (store.acceptsTab ? <TabOwnerField storeId={storeId} value={owner} onChange={setOwner} /> : <TabOff storeId={storeId} onTurnedOn={() => setStore({ ...store, acceptsTab: true })} />)}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
