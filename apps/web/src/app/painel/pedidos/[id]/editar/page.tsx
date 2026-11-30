'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { OrderForm } from '@/components/orders/order-form';
import { Alert } from '@/components/ui';
import { api } from '@/lib/api';
import type { OrderDetail } from '@/lib/orders';

type DetailWithStore = OrderDetail & { storeId: string };

export default function EditOrderPage() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<DetailWithStore | null>(null);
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
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/painel/pedidos" className="text-sm text-zinc-500 hover:underline">
          ← Pedidos
        </Link>
        <h1 className="text-xl font-semibold md:text-2xl">Editar pedido #{order.number}</h1>
      </div>
      <OrderForm storeId={order.storeId} order={order} />
    </div>
  );
}
