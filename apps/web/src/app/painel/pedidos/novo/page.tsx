'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { OrderForm } from '@/components/orders/order-form';

function NewOrder() {
  const storeId = useSearchParams().get('loja');
  if (!storeId) {
    return (
      <p className="text-zinc-600">
        Abra pelo quadro de{' '}
        <Link href="/painel/pedidos" className="text-brand underline">
          Pedidos
        </Link>
        .
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/painel/pedidos" className="text-sm text-zinc-500 hover:underline">
          ← Pedidos
        </Link>
        <h1 className="text-xl font-semibold md:text-2xl">Novo pedido</h1>
      </div>
      <OrderForm storeId={storeId} />
    </div>
  );
}

export default function NewOrderPage() {
  return (
    <Suspense>
      <NewOrder />
    </Suspense>
  );
}
