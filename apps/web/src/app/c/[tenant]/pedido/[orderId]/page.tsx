import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { OxeLoading } from '@/components/catalog/oxe-loading';
import { OrderTracker } from '@/components/catalog/order-tracker';
import { brandStyle, fetchPublic, type PublicOrder, type PublicTenant } from '@/lib/catalog';
import { storePath } from '@/lib/catalog-path';
import { catalogBase } from '@/lib/catalog-server';

type Props = PageProps<'/c/[tenant]/pedido/[orderId]'>;

export const metadata: Metadata = { title: 'Acompanhe seu pedido', robots: { index: false } };

async function Tracker({ params }: { params: Props['params'] }) {
  const { tenant, orderId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) notFound();
  const [t, order] = await Promise.all([
    fetchPublic<PublicTenant>(`/${tenant}`),
    fetchPublic<PublicOrder>(`/${tenant}/orders/${orderId}`),
  ]);
  if (!t || !order) notFound();
  const base = await catalogBase(tenant);
  return (
    <div style={brandStyle(t.branding)} className="min-h-screen bg-zinc-50">
      <OrderTracker initial={order} tenantKey={tenant} branding={t.branding} base={base} menuHref={storePath(base, order.storeSlug, t.stores.length === 1)} />
    </div>
  );
}

export default function OrderPage({ params }: Props) {
  return (
    <Suspense fallback={<OxeLoading text="Carregando pedido…" />}>
      <Tracker params={params} />
    </Suspense>
  );
}
