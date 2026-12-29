import type { Metadata } from 'next';
import { AllOrders } from '@/components/marketplace/all-orders';
import { SiteShell } from '@/components/site/site-shell';
import { marketplaceAppMetadata, marketplaceViewport } from '@/lib/pwa';

export const metadata: Metadata = { ...marketplaceAppMetadata, title: 'Meus pedidos', robots: { index: false } };
export const viewport = marketplaceViewport;

export default function OrdersPage() {
  return (
    <SiteShell appTab="pedidos">
      <AllOrders />
    </SiteShell>
  );
}
