'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { PLATFORM_NAME } from '@/lib/platform';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://oxedelivery.com').replace(/\/+$/, '');
const never = () => () => undefined;
const useLocation = (read: (l: Location) => string) => useSyncExternalStore(never, () => read(window.location), () => '');

/**
 * No endereço próprio da loja (loja.oxedelivery.com, pedidos.loja.com.br), "/" é o cardápio dela:
 * os links para páginas da plataforma precisam do endereço completo.
 */
function siteOrigin(l: Location) {
  if (l.hostname === new URL(SITE).hostname || l.hostname === 'localhost' || l.hostname === '127.0.0.1') return '';
  return l.hostname.endsWith('.localhost') ? `${l.protocol}//localhost:${l.port}` : SITE;
}

const BUTTON = 'inline-flex min-h-12 items-center justify-center rounded-xl px-5 text-center font-semibold';
const DARK = `${BUTTON} bg-zinc-900 text-white hover:bg-zinc-800`;
const LIGHT = `${BUTTON} bg-white text-zinc-900 ring-1 ring-zinc-300 hover:bg-zinc-50`;

/** Tela cheia com a cara da plataforma, para quando algo não existe ou deu errado. */
export function OxeNotice({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-1 flex-col items-center justify-center gap-8 bg-[#FFCC00] px-5 py-10 text-center text-zinc-900">
      <div>
        <h1>
          <span className="block text-7xl font-black italic leading-none tracking-tight sm:text-8xl">Oxe!</span>
          <span className="mt-4 block text-balance text-2xl font-bold sm:text-3xl">{title}</span>
        </h1>
        <p className="mx-auto mt-3 max-w-md text-balance">{text}</p>
      </div>
      {children}
      <p className="text-sm font-bold">{PLATFORM_NAME}</p>
    </main>
  );
}

/** Link para uma página da plataforma, de qualquer endereço. */
export function SiteLink({ href, light, children }: { href: string; light?: boolean; children: ReactNode }) {
  const origin = useLocation(siteOrigin);
  return (
    <a href={origin + href} className={light ? LIGHT : DARK}>
      {children}
    </a>
  );
}

const slugParam = (v: string | string[] | undefined) => (typeof v === 'string' && /^[a-z0-9-]{2,60}$/.test(v) ? v : '');

/** Convite para indicar, já com o nome que a pessoa tentou abrir. */
export function SuggestStoreLink() {
  const slug = slugParam(useParams().tenant);
  return <SiteLink href={slug ? `/indicar?loja=${slug}` : '/indicar'}>Indicar uma loja</SiteLink>;
}

/** Volta ao cardápio da loja do endereço atual (pedido ou avaliação que não existe). */
export function BackToMenuLink() {
  const tenant = slugParam(useParams().tenant);
  const own = useLocation((l) => (siteOrigin(l) ? '1' : ''));
  return (
    <a href={own || !tenant ? '/' : `/${tenant}`} className={DARK}>
      Ver o cardápio da loja
    </a>
  );
}

/** Página inexistente: cada área volta para o seu começo. */
const AREAS = [
  { path: '/painel', label: 'Voltar ao painel' },
  { path: '/plataforma', label: 'Voltar à administração' },
  { path: '/revenda', label: 'Voltar à revenda' },
  { path: '/garcom', label: 'Voltar ao app do garçom' },
  { path: '/entregador', label: 'Voltar ao app do entregador' },
];
export function BackHomeLinks() {
  const path = useLocation((l) => l.pathname);
  const area = AREAS.find((a) => path.startsWith(`${a.path}/`));
  if (area)
    return (
      <a href={area.path} className={DARK}>
        {area.label}
      </a>
    );
  return (
    <div className="flex flex-wrap justify-center gap-3">
      <SiteLink href="/">Ver lojas da cidade</SiteLink>
      <SiteLink href="/pedidos" light>
        Meus pedidos
      </SiteLink>
    </div>
  );
}

/** Erro inesperado. */
export function ErrorNotice({ retry }: { retry: () => void }) {
  return (
    <OxeNotice title="Algo deu errado" text="Não foi culpa sua. Tente de novo; se continuar, espere um minutinho e volte.">
      <div className="flex flex-wrap justify-center gap-3">
        <button onClick={() => retry()} className={DARK}>
          Tentar de novo
        </button>
        <SiteLink href="/" light>
          Ir para o início
        </SiteLink>
      </div>
    </OxeNotice>
  );
}
