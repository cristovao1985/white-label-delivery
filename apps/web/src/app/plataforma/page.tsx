'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { MailTestModal } from '@/components/platform/mail-test-modal';
import { NewClientModal } from '@/components/platform/new-client-modal';
import { ApproveModal, RequestList, TenantList } from '@/components/platform/platform-views';
import { ProspectsView } from '@/components/platform/prospects-view';
import { ResellersView } from '@/components/platform/resellers-view';
import { TwoFactorModal } from '@/components/platform/two-factor-modal';
import { VisitsView } from '@/components/platform/visits-view';
import { Alert, Button } from '@/components/ui';
import { OxeLogo } from '@/components/site/oxe-logo';
import { platformApi, platformAuth, platformStyle, type PlatformTenant, type RequestStatus, type SignupRequest } from '@/lib/platform';
import { ClientsProvider, type ClientsScope, type PlatformSettings, type Reseller } from '@/lib/reseller';

const TABS = [
  { id: 'requests', label: 'Solicitações' },
  { id: 'tenants', label: 'Clientes' },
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

  useEffect(() => {
    if (!platformAuth.token) {
      router.replace('/plataforma/entrar');
      return;
    }
    platformApi<{ name: string }>('/platform/auth/me').then(setAdmin, () => undefined);
  }, [router]);

  useEffect(() => {
    if (!platformAuth.token || tab === 'visits' || tab === 'prospects') return; // estas abas buscam os próprios dados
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
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 md:h-14 md:flex-nowrap md:py-0">
          <OxeLogo size="sm" />
          <span className="rounded bg-white/10 px-2 py-0.5 text-xs">Plataforma</span>
          <nav className="order-last -mx-1 flex w-full gap-1 overflow-x-auto whitespace-nowrap md:order-none md:mx-0 md:ml-4 md:w-auto">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setResellerFilter('');
                  setTab(t.id);
                }}
                className={`rounded-lg px-3 py-1.5 text-sm ${tab === t.id ? 'bg-white/15 font-medium' : 'text-white/70 hover:bg-white/10'}`}
              >
                {t.label}
                {t.id === 'requests' && (data?.counts.new ?? 0) > 0 && <span className="ml-1.5 rounded-full bg-brand px-1.5 text-xs text-brand-contrast">{data?.counts.new}</span>}
              </button>
            ))}
            <Link href="/plataforma/vendas" className="rounded-lg px-3 py-1.5 text-sm text-white/70 hover:bg-white/10">
              Kit de vendas
            </Link>
          </nav>
          <span className="ml-auto hidden text-sm text-white/60 sm:block">{admin?.name}</span>
          <button onClick={() => setMailTest(true)} className="ml-auto text-sm text-white/70 hover:text-white sm:ml-0">
            E-mail
          </button>
          <button onClick={() => setSecurity(true)} className="text-sm text-white/70 hover:text-white">
            Segurança
          </button>
          <button
            onClick={() => {
              platformAuth.clear();
              router.replace('/plataforma/entrar');
            }}
            className="text-sm text-white/70 hover:text-white"
          >
            Sair
          </button>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6">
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
        ) : tab === 'prospects' ? (
          <ProspectsView />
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
