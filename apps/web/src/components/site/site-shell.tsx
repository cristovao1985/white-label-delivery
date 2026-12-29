import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { COMPANY } from '@/lib/company';
import { LANDINGS } from '@/lib/landings';
import { platformStyle } from '@/lib/platform';
import { OxeLogo } from './oxe-logo';
import { AppTabs, type AppTab } from '@/components/marketplace/app-tabs';
import { OrdersLink } from '@/components/marketplace/orders-link';
import { StoreAreaLink } from './store-area-link';

export function Logo({ className = '' }: { className?: string }) {
  return (
    <Link href="/" className={`flex items-center ${className}`}>
      <OxeLogo />
    </Link>
  );
}

/**
 * Cabeçalho e rodapé do site público (marketplace e página para empresas).
 * appTab: tela do app do cliente. Aberta como app, o menu de baixo entra no lugar do cabeçalho e do rodapé.
 */
export function SiteShell({ children, nav, appTab }: { children: ReactNode; nav?: ReactNode; appTab?: AppTab }) {
  return (
    <div className="flex min-h-dvh flex-col bg-white text-zinc-900" style={platformStyle as CSSProperties}>
      <header className={`sticky top-0 z-30 border-b border-zinc-100 bg-white/90 backdrop-blur ${appTab ? 'app:hidden' : ''}`}>
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4">
          <Logo />
          <div className="ml-auto flex items-center gap-1 text-sm sm:gap-2">
            {nav}
            <OrdersLink />
            <Link href="/para-empresas" className="hidden rounded-lg px-3 py-2 font-medium text-zinc-700 hover:bg-zinc-100 sm:block app:hidden">
              Para empresas
            </Link>
            <StoreAreaLink className="rounded-lg px-3 py-2 font-medium text-zinc-700 hover:bg-zinc-100" />
          </div>
        </div>
      </header>
      <div className="flex-1">{children}</div>
      {appTab && (
        <>
          <p className="hidden pb-24 text-center text-sm app:block">
            <Link href="/privacidade" className="inline-flex min-h-11 items-center px-3 text-zinc-600">
              Privacidade
            </Link>
          </p>
          <AppTabs current={appTab} />
        </>
      )}
      <footer className={`border-t border-zinc-100 bg-zinc-50 ${appTab ? 'app:hidden' : ''}`}>
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-zinc-500 sm:flex-row sm:items-center">
          <Logo className="text-zinc-800" />
          <nav className="flex flex-wrap gap-x-5 gap-y-2 sm:ml-auto">
            <Link href="/" className="hover:text-zinc-800">
              Pedir delivery
            </Link>
            <Link href="/para-empresas" className="hover:text-zinc-800 app:hidden">
              Para empresas
            </Link>
            <Link href="/para-empresas#solicitar" className="hover:text-zinc-800 app:hidden">
              Solicitar acesso
            </Link>
            <Link href="/privacidade" className="hover:text-zinc-800">
              Privacidade
            </Link>
            <Link href="/privacidade-whatsapp" className="hover:text-zinc-800 app:hidden">
              Privacidade do plugin
            </Link>
            <StoreAreaLink className="hover:text-zinc-800" />
          </nav>
        </div>
        <nav aria-label="Para o seu negócio" className="app:hidden mx-auto flex max-w-6xl flex-wrap gap-x-5 gap-y-2 px-4 pb-8 text-sm text-zinc-600">
          {Object.entries(LANDINGS).map(([slug, l]) => (
            <Link key={slug} href={`/para-empresas/${slug}`} className="py-1 hover:text-zinc-900">
              {l.label}
            </Link>
          ))}
        </nav>
        {COMPANY.legalName && (
          <p className="mx-auto max-w-6xl px-4 pb-8 text-xs text-zinc-500">
            {[COMPANY.legalName, COMPANY.cnpj && `CNPJ ${COMPANY.cnpj}`, COMPANY.city, COMPANY.email].filter(Boolean).join(' · ')}
          </p>
        )}
      </footer>
    </div>
  );
}
