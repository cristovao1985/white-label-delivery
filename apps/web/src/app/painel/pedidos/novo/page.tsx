'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { OrderForm } from '@/components/orders/order-form';

function NewOrder() {
  const params = useSearchParams();
  const storeId = params.get('loja');
  const table = params.get('mesa') ?? '';
  const tables = params.get('volta') === 'mesas';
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
        <Link href={tables ? '/painel/mesas' : '/painel/pedidos'} className="text-sm text-zinc-500 hover:underline">
          ← {tables ? 'Mesas' : 'Pedidos'}
        </Link>
        <h1 className="text-xl font-semibold md:text-2xl max-md:tight:hidden">Novo pedido{table && ` · Mesa ${table}`}</h1>
      </div>
      <OrderForm storeId={storeId} initial={table ? { channel: 'counter', mode: 'table', name: '', phone: '', table: table.slice(0, 20) } : undefined} />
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
