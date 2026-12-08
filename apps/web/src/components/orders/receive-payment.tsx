'use client';

import { useState } from 'react';
import { Alert, Button, Field, Modal, Select } from '@/components/ui';
import { api, formatBRL } from '@/lib/api';
import { PAYMENT_LABEL, RECEIVE_METHODS, type OrderDetail, type ReceiveMethod } from '@/lib/orders';

/**
 * "Receber pagamento": pedido só é concluído com a forma definida e pago.
 * Abre quando alguém tenta concluir um pedido ainda a receber.
 */
export function ReceivePaymentModal({
  order,
  onPaid,
  onClose,
}: {
  order: { id: string; number: number; totalCents: number; paymentMethod: string | null };
  onPaid: (o: OrderDetail) => void;
  onClose: () => void;
}) {
  const current = RECEIVE_METHODS.includes(order.paymentMethod as ReceiveMethod) ? (order.paymentMethod as ReceiveMethod) : '';
  const [method, setMethod] = useState<ReceiveMethod | ''>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function confirm() {
    if (!method) return setError('Escolha como o cliente pagou');
    setBusy(true);
    setError('');
    try {
      const o = await api<OrderDetail>(`/orders/${order.id}/paid`, { method: 'PUT', json: { isPaid: true, paymentMethod: method }, notify: 'Pagamento registrado' });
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
          <Button disabled={busy || !method} onClick={confirm}>
            {busy ? 'Salvando…' : 'Recebido, concluir'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-zinc-700">
          Para concluir, o pedido precisa estar pago. Total: <strong>{formatBRL(order.totalCents)}</strong>
        </p>
        <Field label="Como o cliente pagou?">
          <Select value={method} onChange={(e) => setMethod(e.target.value as ReceiveMethod)} autoFocus>
            <option value="">Escolha…</option>
            {RECEIVE_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_LABEL[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}
