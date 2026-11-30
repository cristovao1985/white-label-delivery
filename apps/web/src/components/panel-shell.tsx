'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { auth } from '@/lib/api';
import { BrandProvider, useBrand } from '@/lib/brand';

const NAV = [
  { href: '/painel/pedidos', label: 'Pedidos' },
  { href: '/painel/relatorios', label: 'Relatórios' },
  { href: '/painel/cardapio', label: 'Cardápio' },
  { href: '/painel/entregadores', label: 'Entregadores' },
  { href: '/painel', label: 'Lojas' },
  { href: '/painel/marca', label: 'Identidade visual' },
];

function Logo({ size = 'h-10 w-10' }: { size?: string }) {
  const { branding } = useBrand();
  return branding?.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={branding.logoUrl} alt="" className={`${size} rounded-lg bg-white object-contain`} />
  ) : (
    <div className={`${size} flex shrink-0 items-center justify-center rounded-lg bg-brand font-bold text-brand-contrast`}>
      {branding?.displayName?.[0] ?? '·'}
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const { branding } = useBrand();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  const nav = (
    <>
      <nav className="flex flex-col gap-1">
        {NAV.map((item) => {
          const active = item.href === '/painel' ? pathname === '/painel' || pathname.startsWith('/painel/lojas') : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMenuOpen(false)}
              className={`rounded-lg px-3 py-2.5 text-sm ${active ? 'bg-white/15 font-medium' : 'text-white/75 hover:bg-white/10'}`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <button
        onClick={() => {
          auth.clear();
          router.replace('/entrar');
        }}
        className="mt-auto rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/10"
      >
        Sair
      </button>
    </>
  );

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* celular: barra no topo + menu deslizante */}
      <header className="sticky top-0 z-30 flex items-center gap-3 bg-brand-secondary px-4 py-3 text-white md:hidden">
        <button onClick={() => setMenuOpen(true)} aria-label="Abrir menu" className="-ml-1 rounded-lg p-1.5 text-2xl leading-none hover:bg-white/10">
          ☰
        </button>
        <Logo size="h-8 w-8" />
        <span className="truncate font-semibold">{branding?.displayName ?? ''}</span>
      </header>
      {menuOpen && (
        <div className="fixed inset-0 z-40 md:hidden" onClick={() => setMenuOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <aside
            className="absolute inset-y-0 left-0 flex w-64 flex-col bg-brand-secondary p-4 text-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-6 flex items-center gap-3">
              <Logo />
              <span className="flex-1 font-semibold leading-tight">{branding?.displayName ?? ''}</span>
              <button onClick={() => setMenuOpen(false)} aria-label="Fechar menu" className="text-2xl leading-none text-white/70">
                ×
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      {/* computador: menu fixo à esquerda */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-brand-secondary p-4 text-white md:flex">
        <div className="mb-8 flex items-center gap-3">
          <Logo />
          <span className="font-semibold leading-tight">{branding?.displayName ?? ''}</span>
        </div>
        {nav}
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">{children}</main>
    </div>
  );
}

export function PanelShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  // null no servidor; true/false no navegador
  const hasToken = useSyncExternalStore(
    () => () => {},
    () => !!auth.token,
    () => null,
  );

  useEffect(() => {
    if (hasToken === false) router.replace('/entrar');
  }, [hasToken, router]);

  // no servidor (null) renderiza o esqueleto; no navegador sem login, nada (e redireciona)
  if (hasToken === false) return null;
  return (
    <BrandProvider>
      <Shell>{children}</Shell>
    </BrandProvider>
  );
}
