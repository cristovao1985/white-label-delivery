'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input, Modal } from '@/components/ui';
import { api } from '@/lib/api';
import { cleanTab, type OrderDetail } from '@/lib/orders';

/** O cliente mudou de lugar: a conta inteira vai para outra mesa ou comanda (a API recusa número já em uso). */
export function ChangeTableModal({ order, onClose, onSaved }: { order: OrderDetail; onClose: () => void; onSaved: (o: OrderDetail) => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const to = cleanTab(value);

  // Enter também salva: o leitor de código de barras envia o número e o Enter
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!to || busy) return;
    setBusy(true);
    setError('');
    try {
      onSaved(await api<OrderDetail>(`/orders/${order.id}/table`, { method: 'PUT', json: { tableLabel: to }, notify: `Conta movida para a mesa/comanda ${to}` }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Trocar mesa ou comanda · Pedido #${order.number}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" form="trocar-mesa" disabled={busy || !to}>
            {busy ? 'Trocando…' : 'Trocar'}
          </Button>
        </>
      }
    >
      <form id="trocar-mesa" onSubmit={save} className="flex flex-col gap-4 text-sm">
        <p className="text-zinc-700">
          {order.tableLabel ? (
            <>
              Hoje na mesa/comanda <strong>{order.tableLabel}</strong>.
            </>
          ) : (
            'Este pedido ainda não tem mesa ou comanda.'
          )}{' '}
          A conta inteira vai junto, com todos os itens.
        </p>
        <Field label="Nova mesa ou comanda">
          <Input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="Digite ou leia o código" inputMode="numeric" maxLength={20} />
        </Field>
        <Alert>{error}</Alert>
      </form>
    </Modal>
  );
}
