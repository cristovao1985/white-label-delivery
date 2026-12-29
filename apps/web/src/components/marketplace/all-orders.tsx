'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { ReceiptText } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import { tenantPath } from '@/lib/catalog-path';
import { isActive, statusText, useAllOrders, type TenantOrder } from '@/lib/my-orders';
import { refreshOrder, when } from '@/components/catalog/my-orders';

const REFRESH_MS = 30_000;

/** Atualiza os pedidos em andamento enquanto a página está aberta. */
export function useRefreshOrders(orders: TenantOrder[]) {
  const active = orders.filter(isActive).map((o) => `${o.tenant}/${o.id}`).join(',');
  useEffect(() => {
    if (!active) return;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      for (const x of active.split(',')) {
        const [tenant, id] = x.split('/');
        void refreshOrder(tenant, id);
      }
    };
    refresh();
    const t = setInterval(refresh, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [active]);
}

/** Pedidos feitos neste aparelho, em todas as lojas. */
export function AllOrders() {
  const orders = useAllOrders();
  useRefreshOrders(orders);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-16 pt-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Meus pedidos</h1>
        <p className="mt-1 text-sm text-zinc-600">Os pedidos feitos neste aparelho, em todas as lojas.</p>
      </header>
      {orders.length === 0 ? (
        <div className="rounded-2xl bg-zinc-50 p-8 text-center">
          <ReceiptText aria-hidden className="mx-auto h-10 w-10 text-zinc-400" strokeWidth={1.5} />
          <h2 className="mt-3 text-lg font-semibold">Nenhum pedido por aqui ainda</h2>
          <p className="mt-1 text-zinc-600">Quando você pedir, dá para acompanhar por esta tela.</p>
          <Link href="/" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-brand px-5 font-semibold text-brand-contrast">
            Ver lojas
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {orders.map((o) => {
            const active = isActive(o);
            const base = tenantPath(o.tenant);
            return (
              <li key={`${o.tenant}/${o.id}`} className="flex min-w-0 flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <h2 className="min-w-0 break-words font-semibold">{o.brandName ?? o.storeName}</h2>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      active ? 'bg-brand text-brand-contrast' : o.status === 'cancelled' ? 'bg-red-50 text-red-700' : 'bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    {statusText(o)}
                  </span>
                </div>
                <p className="-mt-1 text-xs text-zinc-500">
                  Pedido #{o.number} · {when(o.placedAt)}
                </p>
                <p className="line-clamp-2 break-words text-sm text-zinc-700">{o.summary}</p>
                <p className="text-sm font-semibold">{formatBRL(o.totalCents)}</p>
                <div className="grid grid-cols-2 gap-2">
                  <Link href={`${base}/pedido/${o.id}`} className="flex min-h-11 items-center justify-center rounded-lg border border-zinc-300 px-2 text-sm font-medium">
                    {active ? 'Acompanhar' : 'Ver pedido'}
                  </Link>
                  <Link href={`${base}/${o.storeSlug}`} className="flex min-h-11 items-center justify-center rounded-lg bg-brand px-2 text-sm font-medium text-brand-contrast">
                    Ir à loja
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
