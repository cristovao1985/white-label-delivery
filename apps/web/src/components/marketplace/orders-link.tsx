'use client';

import Link from 'next/link';
import { ReceiptText } from 'lucide-react';
import { useStandalone } from '@/components/install-app';
import { useAllOrders } from '@/lib/my-orders';

/** "Meus pedidos" no topo do site: sempre no app; no navegador, só para quem já pediu neste aparelho. */
export function OrdersLink() {
  const standalone = useStandalone();
  const orders = useAllOrders();
  if (!standalone && !orders.length) return null;
  return (
    <Link href="/pedidos" className="flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 font-medium text-zinc-700 hover:bg-zinc-100">
      <ReceiptText aria-hidden strokeWidth={1.75} className="h-4 w-4" />
      Meus pedidos
    </Link>
  );
}
