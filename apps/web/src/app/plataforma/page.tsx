'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { InstallAppButton } from '@/components/install-app';
import { MailTestModal } from '@/components/platform/mail-test-modal';
import { PlatformMobileNav } from '@/components/platform/mobile-nav';
import { NewClientModal } from '@/components/platform/new-client-modal';
import { ApproveModal, RequestList, TenantList } from '@/components/platform/platform-views';
import { PlatformBillingView } from '@/components/platform/platform-billing-view';
import { ProspectsView } from '@/components/platform/prospects-view';
import { ResellersView } from '@/components/platform/resellers-view';
import { TwoFactorModal } from '@/components/platform/two-factor-modal';
import { VisitsView } from '@/components/platform/visits-view';
import { Alert, Button } from '@/components/ui';
import { OxeLogo } from '@/components/site/oxe-logo';
import { platformApi, platformAuth, platformStyle, type PlatformTenant, type RequestStatus, type SignupRequest } from '@/lib/platform';
import { PLATFORM_APP_NAME } from '@/lib/platform-app';
import { ClientsProvider, type ClientsScope, type PlatformSettings, type Reseller } from '@/lib/reseller';

const TABS = [
  { id: 'requests', label: 'Solicitações' },
  { id: 'tenants', label: 'Clientes' },
  { id: 'billing', label: 'Cobranças' },
  { id: 'resellers', label: 'Revendas' },
  { id: 'visits', label: 'Visitas' },
  { id: 'prospects', label: 'Prospecção' },
] as const;

export default function PlatformPage() {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('requests');
  const [status, setStatus] = useState<RequestStatus | ''>('new');
  const [data, setData] = useState<{ requests: SignupRequest[]; counts: Partial<Record<RequestStatus, number>> } | null>(null);
  const [tenants, setTenants] = useState<PlatformTenant[] | null>(null);
  const [resale, setResale] = useState<{ resellers: Reseller[]; settings: PlatformSettings } | null>(null);
  const [resellerFilter, setResellerFilter] = useState('');
  const [admin, setAdmin] = useState<{ name: string } | null>(null);
  const [approving, setApproving] = useState<SignupRequest | null>(null);
  const [creating, setCreating] = useState(false);
  const [mailTest, setMailTest] = useState(false);
  const [security, setSecurity] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  function openTab(id: (typeof TABS)[number]['id']) {
    setResellerFilter('');
    setTab(id);
    window.scrollTo(0, 0);
  }
  function signOut() {
    platformAuth.clear();
    router.replace('/plataforma/entrar');
  }

  useEffect(() => {
    if (!platformAuth.token) {
      router.replace('/plataforma/entrar');
      return;
    }
    platformApi<{ name: string }>('/platform/auth/me').then(setAdmin, () => undefined);
  }, [router]);

  useEffect(() => {
    if (!platformAuth.token || tab === 'visits' || tab === 'prospects' || tab === 'billing') return; // estas abas buscam os próprios dados
    let alive = true;
    const load =
      tab === 'requests'
        ? platformApi<{ requests: SignupRequest[]; counts: Record<RequestStatus, number> }>(`/platform/signup-requests${status ? `?status=${status}` : ''}`).then(
            (d) => alive && setData(d),
          )
        : Promise.all([platformApi<PlatformTenant[]>('/platform/tenants'), platformApi<Reseller[]>('/platform/resellers'), platformApi<PlatformSettings>('/platform/settings')]).then(([t, resellers, settings]) => {
            if (!alive) return;
            setTenants(t);
            setResale({ resellers, settings });
          });
    load.catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [tab, status, version]);

  const scope = useMemo<ClientsScope>(() => ({ kind: 'platform', api: platformApi, base: '/platform', resellers: resale?.resellers ?? [], settings: resale?.settings ?? null }), [resale]);

  return (
    <ClientsProvider value={scope}>
    <div className="min-h-dvh bg-zinc-50" style={platformStyle}>
      <header className="border-b border-zinc-200 bg-zinc-900 text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-x-4 px-4">
          <OxeLogo size="sm" />
          <span className="hidden rounded bg-white/10 px-2 py-0.5 text-xs xl:block">Plataforma</span>
          {/* celular: o menu fica na barra de baixo */}
          <h1 className="text-lg font-semibold lg:hidden">{TABS.find((t) => t.id === tab)!.label}</h1>
          <nav className="hidden gap-1 xl:ml-4 whitespace-nowrap lg:flex">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => openTab(t.id)}
                className={`rounded-lg px-2 py-1.5 text-sm xl:px-3 ${tab === t.id ? 'bg-white/15 font-medium' : 'text-white/70 hover:bg-white/10'}`}
              >
                {t.label}
                {t.id === 'requests' && (data?.counts.new ?? 0) > 0 && <span className="ml-1.5 rounded-full bg-brand px-1.5 text-xs text-brand-contrast">{data?.counts.new}</span>}
              </button>
            ))}
            <Link href="/plataforma/vendas" className="rounded-lg px-2 py-1.5 text-sm xl:px-3 text-white/70 hover:bg-white/10">
              Kit de vendas
            </Link>
            <InstallAppButton appName={PLATFORM_APP_NAME} className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm xl:px-3 text-white/70 hover:bg-white/10" />
          </nav>
          <span className="ml-auto hidden text-sm text-white/60 xl:block">{admin?.name}</span>
          <button onClick={() => setMailTest(true)} className="ml-auto hidden whitespace-nowrap text-sm text-white/70 hover:text-white lg:block xl:ml-0">
            E-mail
          </button>
          <button onClick={() => setSecurity(true)} className="hidden text-sm text-white/70 hover:text-white lg:block">
            Segurança
          </button>
          <button
            onClick={signOut}
            className="hidden text-sm text-white/70 hover:text-white lg:block"
          >
            Sair
          </button>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:py-6">
        {error && <Alert>{error}</Alert>}
        {tab === 'requests' ? (
          <RequestList
            data={data}
            status={status}
            onStatus={(s) => {
              setStatus(s);
              setData(null);
            }}
            onChanged={reload}
            onApprove={setApproving}
          />
        ) : tab === 'visits' ? (
          <VisitsView />
        ) : tab === 'billing' ? (
          <PlatformBillingView />
        ) : tab === 'prospects' ? (
          <ProspectsView onClientCreated={reload} />
        ) : tab === 'resellers' ? (
          <ResellersView
            resellers={resale?.resellers ?? null}
            settings={resale?.settings ?? null}
            tenants={tenants}
            onChanged={reload}
            onSeeClients={(id) => {
              setResellerFilter(id);
              setTab('tenants');
            }}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-zinc-600">Cadastre um cliente completo (negócio, dono e loja) ou ajude um cliente pelo painel dele.</p>
              <Button onClick={() => setCreating(true)}>+ Novo cliente</Button>
            </div>
            <TenantList tenants={tenants} onChanged={reload} initialReseller={resellerFilter} />
          </>
        )}
      </main>

      <PlatformMobileNav tab={tab} newRequests={data?.counts.new ?? 0} onTab={openTab} onMail={() => setMailTest(true)} onSecurity={() => setSecurity(true)} onSignOut={signOut} />

      {mailTest && <MailTestModal onClose={() => setMailTest(false)} />}
      {security && <TwoFactorModal onClose={() => setSecurity(false)} />}

      {creating && (
        <NewClientModal
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            reload();
          }}
        />
      )}

      {approving && (
        <ApproveModal
          request={approving}
          onClose={() => setApproving(null)}
          onDone={() => {
            setApproving(null);
            reload();
          }}
        />
      )}
    </div>
    </ClientsProvider>
  );
}
