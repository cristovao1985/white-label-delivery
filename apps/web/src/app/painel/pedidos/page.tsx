'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Helmet } from '@/components/icons';
import { NowView } from '@/components/deliveries/views';
import { OrderBoard } from '@/components/orders/order-board';
import { PauseOrders } from '@/components/orders/pause-orders';
import { Alert, Button, Modal, Select } from '@/components/ui';
import { useCan } from '@/lib/permissions';
import { api, type StoreSummary } from '@/lib/api';

export default function OrdersPage() {
  const can = useCan();
  const canManage = can('orders.manage');
  /** janela grande com o mapa e os entregadores (sem sair do quadro) */
  const [couriersOpen, setCouriersOpen] = useState(false);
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
    <div className="flex h-[calc(100dvh-5.75rem-var(--faixa,0px))] flex-col gap-3 md:h-[calc(100dvh-4rem-var(--faixa,0px))] low:h-[calc(100dvh-2rem-var(--faixa,0px))] low:gap-2">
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
        {store && canManage && <PauseOrders key={store.id} storeId={store.id} />}
        <span className="ml-auto flex items-center gap-2">
          {can('deliveries') && store && (
            <Button variant="ghost" onClick={() => setCouriersOpen(true)} title="Mapa e entregadores em rota">
              <Helmet aria-hidden strokeWidth={1.75} className="h-4 w-4" />
              <span className="hidden sm:inline">Entregadores</span>
            </Button>
          )}
          {can('orders.create') && (
            <Link href={`/painel/pedidos/novo?loja=${storeId}`}>
              <Button>+ Novo pedido</Button>
            </Link>
          )}
        </span>
      </header>
      {store && <OrderBoard key={store.id} storeId={store.id} storeName={store.name} dineIn={!!store.tableCount || !!store.useWaiters} />}
      {couriersOpen && store && (
        <Modal title={`Entregadores · ${store.name}`} onClose={() => setCouriersOpen(false)} huge>
          <NowView storeId={store.id} />
        </Modal>
      )}
    </div>
  );
}
