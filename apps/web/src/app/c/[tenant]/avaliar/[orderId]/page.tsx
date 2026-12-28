import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { OxeLoading } from '@/components/catalog/oxe-loading';
import { ReviewPage } from '@/components/catalog/review-page';
import { brandStyle, fetchPublic, type PublicTenant, type ReviewableOrder } from '@/lib/catalog';
import { storePath } from '@/lib/catalog-path';
import { catalogBase } from '@/lib/catalog-server';

type Props = PageProps<'/c/[tenant]/avaliar/[orderId]'>;

export const metadata: Metadata = { title: 'Como foi seu pedido?', robots: { index: false } };

/** Link que vai na mensagem do WhatsApp quando o pedido é concluído. */
async function Review({ params }: { params: Props['params'] }) {
  const { tenant, orderId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) notFound();
  const [t, order] = await Promise.all([fetchPublic<PublicTenant>(`/${tenant}`), fetchPublic<ReviewableOrder>(`/${tenant}/orders/${orderId}/review`)]);
  if (!t || !order) notFound();
  const base = await catalogBase(tenant);
  return (
    <div style={brandStyle(t.branding)} className="min-h-screen bg-zinc-50">
      <ReviewPage initial={order} tenantKey={tenant} branding={t.branding} menuHref={storePath(base, order.storeSlug, t.stores.length === 1)} />
    </div>
  );
}

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<OxeLoading text="Carregando pedido…" />}>
      <Review params={params} />
    </Suspense>
  );
}
