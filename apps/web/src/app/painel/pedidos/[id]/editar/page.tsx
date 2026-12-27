'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { OrderForm } from '@/components/orders/order-form';
import { Alert } from '@/components/ui';
import { api } from '@/lib/api';
import { useCan } from '@/lib/permissions';
import type { OrderDetail } from '@/lib/orders';

type DetailWithStore = OrderDetail & { storeId: string };

export default function EditOrderPage() {
  return (
    <Suspense>
      <EditOrder />
    </Suspense>
  );
}

function EditOrder() {
  const params = useSearchParams();
  const tables = params.get('volta') === 'mesas';
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<DetailWithStore | null>(null);
  const cashier = useCan()('orders.manage');
  const [error, setError] = useState('');

  useEffect(() => {
    api<DetailWithStore>(`/orders/${id}`)
      .then(setOrder)
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) return <Alert>{error}</Alert>;
  if (!order) return <p className="text-zinc-500">Carregando pedido…</p>;
  if (order.status === 'completed' || order.status === 'cancelled') {
    return <Alert>Pedidos concluídos ou cancelados não podem ser alterados.</Alert>;
  }
  // balcão: só soma itens em conta aberta da loja
  if (!cashier && (order.type === 'delivery' || order.isPaid || order.paymentMethod === 'tab' || order.fromPlatform)) {
    return <Alert>Entrega, pedido pago, fiado e pedido de outra plataforma: peça ao caixa para alterar.</Alert>;
  }
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href={tables ? '/painel/mesas' : '/painel/pedidos'} className="text-sm text-zinc-500 hover:underline">
          ← {tables ? 'Mesas' : 'Pedidos'}
        </Link>
        <h1 className="text-xl font-semibold md:text-2xl">{cashier ? 'Editar pedido' : 'Somar itens no pedido'} #{order.number}</h1>
      </div>
      <OrderForm storeId={order.storeId} order={order} startAdding={params.get('produtos') === '1'} />
    </div>
  );
}
