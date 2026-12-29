import type { Metadata } from 'next';
import { Marketplace } from '@/components/marketplace/marketplace';
import { SiteShell } from '@/components/site/site-shell';
import { JsonLd } from '@/components/site/json-ld';
import { PLATFORM_NAME } from '@/lib/platform';
import { marketplaceAppMetadata, marketplaceViewport } from '@/lib/pwa';
import { organizationData, pageMeta } from '@/lib/seo';

export const metadata: Metadata = {
  ...pageMeta('/', `${PLATFORM_NAME} · peça delivery das lojas da sua cidade`, 'Encontre lojas e produtos perto de você e peça direto pelo cardápio de cada loja.'),
  // app do cliente (instalável): só aqui, no domínio da plataforma
  ...marketplaceAppMetadata,
};

export const viewport = marketplaceViewport;

/** Página inicial do domínio da plataforma: marketplace (busca de lojas e produtos por cidade). */
export default function Home() {
  return (
    <SiteShell appTab="inicio">
      <JsonLd data={organizationData} />
      <Marketplace />
    </SiteShell>
  );
}
