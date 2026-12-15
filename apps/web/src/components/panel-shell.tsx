'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { api, auth, type StoreModule, type StoreSummary } from '@/lib/api';
import { can, pagePermission, ROLE_LABEL, useStoreScope, type Permission, type Role } from '@/lib/permissions';
import { BrandProvider, useBrand } from '@/lib/brand';
import { ChangePasswordModal } from './change-password-modal';
import { InstallAppButton, PwaSetup } from './install-app';
import { LOGIN_PATH } from '@/lib/pwa';
import { PLATFORM_LOGO_TEXT } from '@/lib/platform';
import { GlobalOrderAlerts } from './orders/global-order-alerts';

/** modules: só aparece se alguma loja tem um destes recursos liberado pela plataforma */
const NAV: { href: string; label: string; perm: Permission; waitersOnly?: boolean; modules?: StoreModule[] }[] = [
  { href: '/painel/pedidos', label: 'Pedidos', perm: 'orders.view' },
  { href: '/painel/cozinha', label: 'Monitor da cozinha', perm: 'orders.view', modules: ['kds'] },
  { href: '/painel/telas', label: 'Telas (TV e totem)', perm: 'menu', modules: ['kds', 'totem'] },
  { href: '/painel/comanda-papel', label: 'Comanda de papel', perm: 'orders.manage', modules: ['paperTab'] },
  { href: '/painel/caixa', label: 'Caixa', perm: 'cash' },
  { href: '/painel/cardapio', label: 'Cardápio', perm: 'menu' },
  { href: '/painel/cupons', label: 'Cupons e fidelidade', perm: 'coupons' },
  { href: '/painel/divulgar', label: 'Divulgar', perm: 'marketing' },
  { href: '/painel/entregadores', label: 'Entregadores', perm: 'deliveries' },
  { href: '/painel/garcons', label: 'Garçons', perm: 'waiters', waitersOnly: true },
  { href: '/painel/relatorios', label: 'Relatórios', perm: 'reports' },
  { href: '/painel', label: 'Lojas', perm: 'stores' },
  { href: '/painel/marca', label: 'Identidade visual', perm: 'branding' },
  { href: '/painel/equipe', label: 'Equipe', perm: 'team' },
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

/** Faixa do modo suporte: deixa claro que é a equipe da plataforma mexendo no painel do cliente. */
function SupportBanner() {
  const router = useRouter();
  // lido só no navegador (o servidor não tem o token)
  const support = useSyncExternalStore(
    () => () => {},
    () => JSON.stringify(auth.support),
    () => 'null',
  );
  const info = JSON.parse(support) as { tenantName: string; expiresAt: number } | null;
  if (!info) return null;
  const until = new Date(info.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="sticky top-0 z-50 flex flex-wrap items-center gap-x-3 gap-y-1 bg-amber-400 px-4 py-2 text-sm text-amber-950">
      <strong>Modo suporte</strong>
      <span>
        Você está no painel de <strong>{info.tenantName}</strong> como equipe da plataforma, até {until}. Tudo o que salvar vale para o cliente.
      </span>
      <button
        onClick={() => {
          auth.clear();
          window.close(); // aberto em outra aba pelo /plataforma
          router.replace('/plataforma');
        }}
        className="ml-auto rounded-lg bg-amber-950 px-3 py-1 text-xs font-medium text-white hover:bg-amber-900"
      >
        Sair do modo suporte
      </button>
    </div>
  );
}

/**
 * O que as lojas ativas usam: garçons (menu Garçons) e os recursos liberados pela plataforma (monitor,
 * totem, comanda de papel). Atualiza ao salvar uma loja.
 */
function useStoreFlags() {
  const [flags, setFlags] = useState({ waiters: false, kds: false, totem: false, paperTab: false });
  useEffect(() => {
    let alive = true;
    const check = () =>
      api<StoreSummary[]>('/stores')
        .then((list) => {
          const active = list.filter((s) => s.isActive);
          if (alive)
            setFlags({
              waiters: active.some((s) => s.useWaiters),
              kds: active.some((s) => s.modules?.kds),
              totem: active.some((s) => s.modules?.totem),
              paperTab: active.some((s) => s.modules?.paperTab),
            });
        })
        .catch(() => {});
    check();
    window.addEventListener('dwl:stores-changed', check);
    return () => {
      alive = false;
      window.removeEventListener('dwl:stores-changed', check);
    };
  }, []);
  return flags;
}

function Shell({ children }: { children: ReactNode }) {
  const { branding } = useBrand();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const role = useSyncExternalStore(auth.subscribe, () => auth.role, () => null);
  const restricted = !!useStoreScope();
  const flags = useStoreFlags();
  const usesWaiters = can(role, 'waiters', restricted) && flags.waiters;

  const nav = (
    <>
      <nav className="flex flex-col gap-1">
        {NAV.filter((item) => can(role, item.perm, restricted) && (!item.waitersOnly || usesWaiters) && (!item.modules || item.modules.some((m) => flags[m]))).map((item) => {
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
      {/* rodapé do menu: instalar o app (some se já instalado ou sem suporte) e ajuda */}
      <div className="mt-auto flex flex-col">
        <InstallAppButton
          appName={`${PLATFORM_LOGO_TEXT.replace(/[!.]+$/, '')} Lojista`}
          onDone={() => setMenuOpen(false)}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-white hover:bg-white/10"
        />
        <Link
          href="/painel/ajuda"
          onClick={() => setMenuOpen(false)}
          className={`rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10 ${pathname.startsWith('/painel/ajuda') ? 'bg-white/15 font-medium text-white' : 'text-white/70'}`}
        >
          Ajuda
        </Link>
      </div>
      <button
        onClick={() => {
          setMenuOpen(false);
          setChangingPassword(true);
        }}
        className="rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/10"
      >
        Alterar senha
      </button>
      <button
        onClick={() => {
          auth.clear();
          router.replace(LOGIN_PATH);
        }}
        className="rounded-lg px-3 py-2 text-left text-sm text-white/70 hover:bg-white/10"
      >
        Sair
      </button>
    </>
  );

  // monitor da cozinha: tela cheia, sem menu (TV ou tablet na cozinha)
  if (pathname.startsWith('/painel/cozinha')) return <>{children}</>;

  return (
    <>
      <SupportBanner />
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
        <main className="min-w-0 flex-1 p-4 md:p-8">
          {(() => {
            const need = pagePermission(pathname);
            if (!need || can(role, need, restricted)) return children;
            return (
              <div className="mx-auto mt-10 max-w-md rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-zinc-200">
                {can(role, need) ? (
                  <>
                    <p className="font-semibold">Esta tela vale para todas as lojas</p>
                    <p className="mt-1 text-sm text-zinc-600">
                      Você cuida só de algumas lojas. Quem altera isso é o dono do negócio ou quem acessa todas as lojas.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold">Seu perfil não acessa esta tela</p>
                    <p className="mt-1 text-sm text-zinc-600">
                      {role ? `Perfil: ${ROLE_LABEL[role as Role] ?? role}. ` : ''}Se precisar, peça ao dono do negócio para mudar o seu acesso em Equipe.
                    </p>
                  </>
                )}
                <Link href="/painel/pedidos" className="mt-4 inline-block text-sm font-medium text-brand hover:underline">
                  Ir para os pedidos
                </Link>
              </div>
            );
          })()}
        </main>
      </div>
      {changingPassword && <ChangePasswordModal onClose={() => setChangingPassword(false)} />}
      <GlobalOrderAlerts />
    </>
  );
}

/** Primeiro acesso: só a troca de senha, sem carregar o painel (a API bloqueia o resto até trocar). */
function FirstAccess() {
  return (
    <BrandProvider>
      <div className="min-h-screen bg-zinc-100">
        <ChangePasswordModal forced />
      </div>
    </BrandProvider>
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

  // o login fica dentro do app do painel (/painel/entrar), mas sem o menu e sem exigir sessão
  const isLogin = usePathname() === LOGIN_PATH;

  useEffect(() => {
    if (hasToken === false && !isLogin) router.replace(LOGIN_PATH);
  }, [hasToken, isLogin, router]);

  const mustChange = useSyncExternalStore(
    (cb) => auth.subscribe(cb),
    () => auth.mustChangePassword,
    () => false,
  );

  if (isLogin) {
    return (
      <>
        <PwaSetup />
        {children}
      </>
    );
  }
  // no servidor (null) renderiza o esqueleto; no navegador sem login, nada (e redireciona)
  if (hasToken === false) return null;
  if (mustChange) return <FirstAccess />;
  return (
    <BrandProvider>
      <Shell>{children}</Shell>
    </BrandProvider>
  );
}
