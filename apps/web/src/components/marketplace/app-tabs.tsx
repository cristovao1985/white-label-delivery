'use client';

import Link from 'next/link';
import { House, ReceiptText, Search } from 'lucide-react';
import { isActive, useAllOrders } from '@/lib/my-orders';

export type AppTab = 'inicio' | 'buscar' | 'pedidos';
export const SEARCH_INPUT_ID = 'busca-app';

const TABS = [
  { id: 'inicio', href: '/', label: 'Início', icon: House },
  { id: 'buscar', href: '/buscar', label: 'Buscar', icon: Search },
  { id: 'pedidos', href: '/pedidos', label: 'Pedidos', icon: ReceiptText },
] as const;

/** Menu de baixo do app do cliente (no navegador não aparece). */
export function AppTabs({ current }: { current: AppTab }) {
  const active = useAllOrders().some(isActive);
  return (
    <nav aria-label="Menu do app" className="fixed inset-x-0 bottom-0 z-30 hidden border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)] app:block">
      <ul className="mx-auto grid max-w-md grid-cols-3">
        {TABS.map(({ id, href, label, icon: Icon }) => {
          const on = id === current;
          return (
            <li key={id}>
              <Link
                href={href}
                aria-current={on ? 'page' : undefined}
                onClick={(e) => {
                  // já está na aba: volta ao topo (e, na busca, abre o teclado)
                  if (!on) return;
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  document.getElementById(SEARCH_INPUT_ID)?.focus({ preventScroll: true });
                }}
                className={`flex h-16 flex-col items-center justify-center gap-1 text-xs ${on ? 'font-semibold text-zinc-900' : 'text-zinc-600'}`}
              >
                <span className="relative">
                  <Icon aria-hidden className="h-6 w-6" strokeWidth={on ? 2.25 : 1.75} />
                  {id === 'pedidos' && active && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-emerald-600 ring-2 ring-white" />}
                </span>
                {label}
                {id === 'pedidos' && active && <span className="sr-only">, com pedido em andamento</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
