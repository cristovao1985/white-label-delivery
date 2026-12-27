'use client';

import { Button, Modal } from '@/components/ui';
import { NEXT, type BoardOrder, type OrderStatus } from '@/lib/orders';

/** A cozinha usa o monitor e ainda não marcou o pedido: tirar de "Fazendo" faz ele sumir da tela dela. */
export const leavesKitchen = (o: BoardOrder, to: OrderStatus) => !!o.kitchenPending && o.status === 'preparing' && (to === 'dispatch' || to === 'completed');

export function KitchenCheckModal({ order, to, onClose, onConfirm }: { order: BoardOrder; to: OrderStatus; onClose: () => void; onConfirm: () => void }) {
  const action = to === 'completed' ? (order.isPaid ? 'Finalizar' : 'Receber e finalizar') : NEXT.preparing!.label(order);
  return (
    <Modal
      title={`A cozinha já terminou o #${order.number}?`}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Ainda não
          </Button>
          <Button autoFocus onClick={onConfirm}>
            Sim: {action.toLowerCase()}
          </Button>
        </>
      }
    >
      <p className="text-sm text-zinc-700">
        <strong>{order.customerName}</strong>: a cozinha ainda não marcou este pedido como pronto no monitor. Se continuar, ele sai da tela da cozinha.
      </p>
    </Modal>
  );
}
