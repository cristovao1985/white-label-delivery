'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { ChevronRight, ReceiptText } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import { PUBLIC_API_URL, type PublicOrder } from '@/lib/catalog';
import { isActive, myOrders, statusText, useMyOrders, type MyOrder } from '@/lib/my-orders';
import { Sheet } from './sheet';

const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return today ? `hoje, ${hm}` : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, ${hm}`;
};

/** Atualiza o status dos pedidos em andamento (a cada 30 s enquanto a página está aberta). */
function useRefreshActive(tenantKey: string, orders: MyOrder[]) {
  const ids = orders.filter(isActive).map((o) => o.id).join(',');
  useEffect(() => {
    if (!ids) return;
    const refresh = () =>
      ids.split(',').forEach(async (id) => {
        const res = await fetch(`${PUBLIC_API_URL}/public/catalog/${tenantKey}/orders/${id}`).catch(() => null);
        if (!res?.ok) return;
        const o: PublicOrder = await res.json();
        myOrders.setStatus(tenantKey, id, o.status);
      });
    refresh();
    const t = setInterval(refresh, 30_000);
    return () => clearInterval(t);
  }, [ids, tenantKey]);
}

/** Faixa no topo do cardápio: "Seu pedido #123 está em preparo · Acompanhar" */
export function ActiveOrderBanner({ tenantKey, base, className = 'mb-3' }: { tenantKey: string; base: string; className?: string }) {
  const orders = useMyOrders(tenantKey);
  useRefreshActive(tenantKey, orders);
  const active = orders.filter(isActive);
  if (!active.length) return null;
  const o = active[0];
  return (
    <Link
      href={`${base}/pedido/${o.id}`}
      className={`${className} flex items-center gap-3 rounded-2xl bg-brand px-4 py-3 text-brand-contrast shadow-sm`}
    >
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-50" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-current" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">
          Pedido #{o.number} · {statusText(o)}
        </span>
        <span className="block truncate text-xs opacity-80">
          {o.storeName}
          {active.length > 1 ? ` · e mais ${active.length - 1} em andamento` : ''}
        </span>
      </span>
      <span className="flex shrink-0 items-center text-sm font-medium">
        Acompanhar
        <ChevronRight aria-hidden className="h-4 w-4" />
      </span>
    </Link>
  );
}

/** Botão "Meus pedidos" (só aparece se este aparelho já fez pedido nesta marca) */
export function MyOrdersButton({ tenantKey, onOpen, className = '' }: { tenantKey: string; onOpen: () => void; className?: string }) {
  const orders = useMyOrders(tenantKey);
  if (!orders.length) return null;
  return (
    <button
      onClick={onOpen}
      className={`inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-sm font-medium text-zinc-800 shadow ring-1 ring-black/5 backdrop-blur ${className}`}
    >
      <ReceiptText aria-hidden strokeWidth={1.75} className="h-4 w-4" />
      Meus pedidos
    </button>
  );
}

export function MyOrdersSheet({
  tenantKey,
  base,
  storeSlug,
  canOrder,
  onReorder,
  onClose,
}: {
  tenantKey: string;
  base: string;
  /** loja aberta agora: só os pedidos dela podem ser repetidos aqui */
  storeSlug: string;
  canOrder: boolean;
  onReorder: (order: MyOrder) => void;
  onClose: () => void;
}) {
  const orders = useMyOrders(tenantKey);
  useRefreshActive(tenantKey, orders);

  return (
    <Sheet onClose={onClose} label="Meus pedidos">
      <header className="border-b border-zinc-100 px-5 py-4 pr-14">
        <h2 className="text-lg font-semibold">Meus pedidos</h2>
        <p className="text-xs text-zinc-500">Pedidos feitos neste aparelho</p>
      </header>
      <ul className="flex flex-col divide-y divide-zinc-100">
        {orders.map((o) => {
          const active = isActive(o);
          const here = o.storeSlug === storeSlug;
          return (
            <li key={o.id} className="flex flex-col gap-2 px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold">
                    #{o.number} <span className="font-normal text-zinc-500">· {when(o.placedAt)}</span>
                  </div>
                  <div className="text-xs text-zinc-500">{o.storeName}</div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                    active ? 'bg-brand text-brand-contrast' : o.status === 'cancelled' ? 'bg-red-50 text-red-700' : 'bg-zinc-100 text-zinc-600'
                  }`}
                >
                  {statusText(o)}
                </span>
              </div>
              <p className="line-clamp-2 text-sm text-zinc-700">{o.summary}</p>
              <div className="flex items-center gap-2">
                <span className="mr-auto text-sm font-semibold">{formatBRL(o.totalCents)}</span>
                <Link href={`${base}/pedido/${o.id}`} className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium">
                  {active ? 'Acompanhar' : 'Ver pedido'}
                </Link>
                {o.lines.length > 0 &&
                  (here ? (
                    <button
                      onClick={() => onReorder(o)}
                      disabled={!canOrder}
                      title={canOrder ? undefined : 'A loja está fechada agora'}
                      className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-brand-contrast disabled:opacity-50"
                    >
                      Pedir de novo
                    </button>
                  ) : (
                    <a href={`${base}/${o.storeSlug}`} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-brand-contrast">
                      Ir à loja
                    </a>
                  ))}
              </div>
            </li>
          );
        })}
      </ul>
      {!canOrder && orders.some((o) => o.storeSlug === storeSlug && o.lines.length) && (
        <p className="px-5 pb-4 text-xs text-zinc-500">A loja está fechada agora: o “Pedir de novo” volta quando ela abrir.</p>
      )}
    </Sheet>
  );
}
