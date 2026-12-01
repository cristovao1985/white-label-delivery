import type { Metadata } from 'next';
import { Marketplace } from '@/components/marketplace/marketplace';
import { SiteShell } from '@/components/site/site-shell';
import { PLATFORM_NAME } from '@/lib/platform';
import { marketplaceAppMetadata, marketplaceViewport } from '@/lib/pwa';

export const metadata: Metadata = {
  title: `${PLATFORM_NAME} · peça delivery das lojas da sua cidade`,
  description: 'Encontre lojas e produtos perto de você e peça direto pelo cardápio de cada loja.',
  // app do cliente (instalável): só aqui, no domínio da plataforma
  ...marketplaceAppMetadata,
};

export const viewport = marketplaceViewport;

/** Página inicial do domínio da plataforma: marketplace (busca de lojas e produtos por cidade). */
export default function Home() {
  return (
    <SiteShell>
      <Marketplace />
    </SiteShell>
  );
}
