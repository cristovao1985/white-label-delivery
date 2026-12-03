'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { OrderBoard } from '@/components/orders/order-board';
import { Alert, Button, Select } from '@/components/ui';
import { useCan } from '@/lib/permissions';
import { api, type StoreSummary } from '@/lib/api';

export default function OrdersPage() {
  const canManage = useCan()('orders.manage');
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<StoreSummary[]>('/stores')
      .then((list) => {
        const active = list.filter((s) => s.isActive);
        setStores(active);
        // abre na loja pedida pelo aviso de pedido novo (?loja=) ou na primeira (lista ordenada por nome)
        const wanted = new URLSearchParams(window.location.search).get('loja');
        setStoreId(active.find((s) => s.id === wanted)?.id ?? active[0]?.id ?? '');
      })
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!stores) return <p className="text-zinc-500">Carregando…</p>;
  if (!stores.length) {
    return (
      <p className="text-zinc-600">
        Cadastre uma loja para receber pedidos.{' '}
        <Link href="/painel/lojas/nova" className="text-brand underline">
          Criar loja
        </Link>
      </p>
    );
  }

  const store = stores.find((s) => s.id === storeId);
  return (
    <div className="flex h-[calc(100dvh-5.5rem)] flex-col gap-3 md:h-[calc(100dvh-4rem)]">
      <header className="flex flex-wrap items-center gap-2 md:gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">Pedidos</h1>
        {stores.length > 1 ? (
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)} className="w-44 md:w-56" aria-label="Loja">
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        ) : (
          <span className="text-zinc-500">{store?.name}</span>
        )}
        {store?.isPaused && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Loja pausada</span>}
        {canManage && (
          <Link href={`/painel/pedidos/novo?loja=${storeId}`} className="ml-auto">
            <Button>+ Novo pedido</Button>
          </Link>
        )}
      </header>
      {store && <OrderBoard key={store.id} storeId={store.id} storeName={store.name} />}
    </div>
  );
}
