'use client';

import { ChevronDown, ClipboardList } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { api, auth, type StoreModule, type StoreSummary } from '@/lib/api';
import { can, pagePermission, ROLE_LABEL, useStoreScope, type Permission, type Role } from '@/lib/permissions';
import { BrandProvider, useBrand } from '@/lib/brand';
import { ChangePasswordModal } from './change-password-modal';
import { InstallAppButton, PwaSetup } from './install-app';
import { LOGIN_PATH } from '@/lib/pwa';
import { leaveStaffPush } from '@/lib/push';
import { PLATFORM_LOGO_TEXT } from '@/lib/platform';
import { OXE_STORE, OXE_STORE_PATH } from '@/lib/oxe-store';
import { tellWhatsAlive, useWhatsEmbed } from '@/lib/whats-embed';
import { platformAuth } from '@/lib/platform';
import { resellerAuth } from '@/lib/reseller';
import { BillingNotice, useBillingStatus } from './billing/billing-notice';
import { GlobalOrderAlerts } from './orders/global-order-alerts';
import { WhatsAttendance } from './whatsapp/whats-attendance';

/** modules: só aparece se alguma loja tem um destes recursos liberado pela plataforma */
interface NavItem {
  href: string;
  label: string;
  perm: Permission;
  waitersOnly?: boolean;
  modules?: StoreModule[];
  /** só aparece se a mensalidade deste cliente é cobrada pelo sistema */
  billing?: boolean;
}
/** fora dos grupos, sempre no topo: a tela mais usada */
const ORDERS: NavItem = { href: '/painel/pedidos', label: 'Pedidos', perm: 'orders.view' };
const NAV: { title: string; items: NavItem[] }[] = [
  {
    title: 'Atendimento',
    items: [
      { href: '/painel/mesas', label: 'Mesas', perm: 'orders.create' },
      { href: '/painel/historico', label: 'Histórico de pedidos', perm: 'orders.manage' },
      { href: '/painel/cozinha', label: 'Monitor da cozinha', perm: 'orders.view', modules: ['kds'] },
      { href: '/painel/comanda-papel', label: 'Comanda de papel', perm: 'orders.manage', modules: ['paperTab'] },
    ],
  },
  {
    title: 'Financeiro',
    items: [
      { href: '/painel/caixa', label: 'Caixa', perm: 'cash' },
      { href: '/painel/clientes', label: 'Clientes e fiado', perm: 'customers' },
      { href: '/painel/relatorios', label: 'Relatórios', perm: 'reports' },
      { href: '/painel/mensalidade', label: 'Mensalidade', perm: 'billing', billing: true },
    ],
  },
  {
    title: 'Vendas',
    items: [
      { href: '/painel/cardapio', label: 'Cardápio', perm: 'menu' },
      { href: '/painel/cupons', label: 'Cupons e fidelidade', perm: 'coupons' },
      { href: '/painel/divulgar', label: 'Divulgar', perm: 'marketing' },
      { href: '/painel/tv', label: 'Oxe TV', perm: 'menu', modules: ['tv'] },
    ],
  },
  {
    title: 'Pessoas',
    items: [
      { href: '/painel/entregadores', label: 'Entregadores', perm: 'deliveries' },
      { href: '/painel/garcons', label: 'Garçons', perm: 'waiters', waitersOnly: true },
      { href: '/painel/equipe', label: 'Equipe', perm: 'team' },
    ],
  },
  {
    title: 'Configurações',
    items: [
      { href: OXE_STORE_PATH, label: OXE_STORE, perm: 'orders.view' },
      { href: '/painel', label: 'Lojas', perm: 'stores' },
      { href: '/painel/marca', label: 'Identidade visual', perm: 'branding' },
      { href: '/painel/telas', label: 'Telas (TV e totem)', perm: 'menu', modules: ['kds', 'totem', 'tv'] },
    ],
  },
];
/** grupos que a pessoa fechou (lembrado neste aparelho) */
const CLOSED_KEY = 'dwl.menu-fechado';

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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-amber-400 px-4 py-2 text-sm text-amber-950">
      <strong>Modo suporte</strong>
      <span>
        Você está no painel de <strong>{info.tenantName}</strong> como equipe da plataforma, até {until}. Tudo o que salvar vale para o cliente.
      </span>
      <button
        onClick={() => {
          auth.clear();
          window.close(); // aberto em outra aba pelo /plataforma
          router.replace(resellerAuth.token && !platformAuth.token ? '/revenda' : '/plataforma');
        }}
        className="ml-auto rounded-lg bg-amber-950 px-3 py-1 text-xs font-medium text-white hover:bg-amber-900"
      >
        Sair do modo suporte
      </button>
    </div>
  );
}

/** Faixas no alto do painel (modo suporte e mensalidade). A altura delas sai da altura do menu e do quadro: sem isso a página sobra e ganha barra de rolagem. */
function TopBars({ children }: { children: ReactNode }) {
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const root = document.documentElement;
    const ro = new ResizeObserver(() => root.style.setProperty('--faixa', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--faixa');
    };
  }, []);
  return (
    <div ref={measure} className="sticky top-0 z-40">
      {children}
    </div>
  );
}

/**
 * O que as lojas ativas usam: garçons (menu Garçons) e os recursos liberados pela plataforma (monitor,
 * totem, comanda de papel). Atualiza ao salvar uma loja.
 */
function useStoreFlags() {
  const [flags, setFlags] = useState({ waiters: false, kds: false, totem: false, paperTab: false, tv: false });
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
              tv: active.some((s) => s.modules?.tv),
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

/** Tela aberta no menu: fundo claro e a marca na cor principal da loja. */
const ACTIVE = "bg-white/15 before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-full before:bg-brand-on-dark before:content-['']";

let closedGroups: ReadonlySet<string> | null = null;
const NONE_CLOSED: ReadonlySet<string> = new Set();
const groupListeners = new Set<() => void>();
function readClosed() {
  if (!closedGroups) {
    try {
      closedGroups = new Set(JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]') as string[]);
    } catch {
      closedGroups = NONE_CLOSED;
    }
  }
  return closedGroups;
}
function toggleGroup(title: string) {
  const next = new Set(readClosed());
  if (!next.delete(title)) next.add(title);
  closedGroups = next;
  try {
    localStorage.setItem(CLOSED_KEY, JSON.stringify([...next]));
  } catch {
    // sem armazenamento: vale só até recarregar
  }
  groupListeners.forEach((l) => l());
}
const useClosedGroups = () =>
  useSyncExternalStore(
    (cb) => {
      groupListeners.add(cb);
      return () => groupListeners.delete(cb);
    },
    readClosed,
    () => NONE_CLOSED,
  );

function Shell({ children }: { children: ReactNode }) {
  const { branding } = useBrand();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const role = useSyncExternalStore(auth.subscribe, () => auth.role, () => null);
  const restricted = !!useStoreScope();
  const embedded = useWhatsEmbed();
  const flags = useStoreFlags();
  const billing = useBillingStatus(role === 'owner');
  const usesWaiters = can(role, 'waiters', restricted) && flags.waiters;
  const closed = useClosedGroups();
  const isActive = (href: string) => (href === '/painel' ? pathname === '/painel' || pathname.startsWith('/painel/lojas') : pathname.startsWith(href));
  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter((item) => can(role, item.perm, restricted) && (!item.waitersOnly || usesWaiters) && (!item.billing || billing?.visible) && (!item.modules || item.modules.some((m) => flags[m]))),
  })).filter((g) => g.items.length);

  const navLink = (item: NavItem, main = false) => (
    <Link
      key={item.href}
      href={item.href}
      onClick={() => setMenuOpen(false)}
      aria-current={isActive(item.href) ? 'page' : undefined}
      className={`relative rounded-lg px-3 text-sm ${main ? 'mb-2 flex items-center gap-2 py-2.5 font-semibold' : 'py-2'} ${
        isActive(item.href) ? `${ACTIVE} text-white ${main ? '' : 'font-medium'}` : main ? 'bg-white/5 text-white hover:bg-white/10' : 'text-white/80 hover:bg-white/10'
      }`}
    >
      {main && <ClipboardList aria-hidden className="h-4 w-4" strokeWidth={1.75} />}
      {item.label}
    </Link>
  );

  const nav = (
    <>
      {can(role, ORDERS.perm, restricted) && navLink(ORDERS, true)}
      <nav aria-label="Menu" className="-mx-2 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 [scrollbar-color:rgb(255_255_255/0.3)_transparent] [scrollbar-width:thin]">
        {groups.map((g) => {
          // a tela aberta fica sempre visível
          const open = !closed.has(g.title) || g.items.some((i) => isActive(i.href));
          return (
            <div key={g.title} className="flex flex-col gap-0.5">
              {/* perfil com poucas telas: sem títulos */}
              {groups.length > 1 && (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => toggleGroup(g.title)}
                  className="flex items-center justify-between rounded-lg px-3 py-1.5 text-left text-xs font-semibold text-white/60 hover:bg-white/10 hover:text-white"
                >
                  {g.title}
                  <ChevronDown aria-hidden className={`h-3.5 w-3.5 transition-transform ${open ? '' : '-rotate-90'}`} />
                </button>
              )}
              {open &&
                g.items.map((item) => navLink(item))}
            </div>
          );
        })}
      </nav>
      {/* rodapé do menu: instalar o app (some se já instalado ou sem suporte) e ajuda */}
      <div className="mt-2 flex flex-col border-t border-white/15 pt-2">
        <InstallAppButton
          appName={`${PLATFORM_LOGO_TEXT.replace(/[!.]+$/, '')} Lojista`}
          onDone={() => setMenuOpen(false)}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-white hover:bg-white/10"
        />
        <Link
          href="/painel/ajuda"
          onClick={() => setMenuOpen(false)}
          className={`rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10 ${pathname.startsWith('/painel/ajuda') ? `relative ${ACTIVE} font-medium text-white` : 'text-white/70'}`}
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
          void leaveStaffPush();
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

  // barra lateral do WhatsApp Web (extensão): estreita, sem o menu do painel
  if (embedded)
    return (
      <>
        <TopBars>
          <SupportBanner />
        </TopBars>
        <main className="min-w-0 overflow-x-clip p-3">{children}</main>
        <GlobalOrderAlerts />
        <WhatsAttendance />
      </>
    );

  return (
    <>
      <TopBars>
        <SupportBanner />
        <BillingNotice status={pathname.startsWith('/painel/mensalidade') ? null : billing} />
      </TopBars>
      <div className="flex min-h-[calc(100dvh-var(--faixa,0px))] flex-col md:flex-row">
        {/* celular: barra no topo + menu deslizante */}
        <header className="sticky top-[var(--faixa,0px)] z-30 flex items-center gap-3 bg-panel-menu px-4 py-3 text-white md:hidden">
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
              className="absolute inset-y-0 left-0 flex w-64 flex-col bg-panel-menu p-4 text-white shadow-xl"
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
        <aside className="sticky top-[var(--faixa,0px)] hidden h-[calc(100dvh-var(--faixa,0px))] w-60 shrink-0 flex-col bg-panel-menu p-4 text-white md:flex">
          <div className="mb-5 flex items-center gap-3">
            <Logo />
            <span className="font-semibold leading-tight">{branding?.displayName ?? ''}</span>
          </div>
          {nav}
        </aside>
        <main className="min-w-0 flex-1 p-4 md:p-8 low:p-4">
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
  useEffect(tellWhatsAlive, []);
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
