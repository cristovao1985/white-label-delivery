import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SearchPage } from '@/components/marketplace/search-page';
import { SiteShell } from '@/components/site/site-shell';
import { marketplaceAppMetadata, marketplaceViewport } from '@/lib/pwa';

export const metadata: Metadata = { ...marketplaceAppMetadata, title: 'Buscar', robots: { index: false } };
export const viewport = marketplaceViewport;

/** Aba "Buscar" do app do cliente. */
export default function BuscarPage() {
  return (
    <SiteShell appTab="buscar">
      <Suspense>
        <SearchPage />
      </Suspense>
    </SiteShell>
  );
}
