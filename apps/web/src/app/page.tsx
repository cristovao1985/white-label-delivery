import type { Metadata } from 'next';
import { Marketplace } from '@/components/marketplace/marketplace';
import { SiteShell } from '@/components/site/site-shell';
import { PLATFORM_NAME } from '@/lib/platform';

export const metadata: Metadata = {
  title: `${PLATFORM_NAME} · peça delivery das lojas da sua cidade`,
  description: 'Encontre lojas e produtos perto de você e peça direto pelo cardápio de cada loja.',
  icons: { icon: '/oxe-icon.svg' },
};

/** Página inicial do domínio da plataforma: marketplace (busca de lojas e produtos por cidade). */
export default function Home() {
  return (
    <SiteShell>
      <Marketplace />
    </SiteShell>
  );
}
