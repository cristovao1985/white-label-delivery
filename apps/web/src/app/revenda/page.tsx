'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { NewClientModal } from '@/components/platform/new-client-modal';
import { TenantList } from '@/components/platform/platform-views';
import { Tiles, monthly } from '@/components/platform/resellers-view';
import { OxeLogo } from '@/components/site/oxe-logo';
import { Alert, Button, Field, Modal, PasswordInput } from '@/components/ui';
import { platformStyle, type PlatformTenant } from '@/lib/platform';
import { ClientsProvider, brl, percent, resellerApi, resellerAuth, type ClientsScope, type Terms } from '@/lib/reseller';

type Me = { name: string; email: string; mustChangePassword: boolean } & Terms;

/** Senha própria: obrigatória no primeiro acesso, quando quiser depois. */
function PasswordModal({ first, onClose, onDone }: { first: boolean; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { accessToken } = await resellerApi<{ accessToken: string }>('/reseller/auth/change-password', { method: 'POST', json: form });
      resellerAuth.set(accessToken);
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={first ? 'Crie a sua senha' : 'Trocar senha'} onClose={onClose} closable={!first}>
      <form onSubmit={save} className="flex flex-col gap-4">
        {first && <p className="text-sm text-zinc-600">A senha que você recebeu é provisória. Crie uma só sua para continuar.</p>}
        <Field label={first ? 'Senha que você recebeu' : 'Senha atual'}>
          <PasswordInput required value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} autoComplete="current-password" />
        </Field>
        <Field label="Senha nova" hint="Pelo menos 8 caracteres">
          <PasswordInput required minLength={8} value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} autoComplete="new-password" />
        </Field>
        {error && <Alert>{error}</Alert>}
        <Button disabled={busy}>{busy ? 'Salvando…' : 'Salvar senha'}</Button>
      </form>
    </Modal>
  );
}

export default function ResellerPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [tenants, setTenants] = useState<PlatformTenant[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [password, setPassword] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    if (!resellerAuth.token) {
      router.replace('/revenda/entrar');
      return;
    }
    let alive = true;
    (async () => {
      const m = await resellerApi<Me>('/reseller/me');
      if (!alive) return;
      setMe(m);
      if (m.mustChangePassword) return;
      const t = await resellerApi<PlatformTenant[]>('/reseller/tenants');
      if (alive) setTenants(t);
    })().catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [router, version]);

  const scope = useMemo<ClientsScope>(
    () => ({ kind: 'reseller', api: resellerApi, base: '/reseller', terms: { minPriceCents: me?.minPriceCents ?? 0, commissionBps: me?.commissionBps ?? 0 } }),
    [me?.minPriceCents, me?.commissionBps],
  );
  const m = monthly(tenants ?? []);

  return (
    <ClientsProvider value={scope}>
      <div className="min-h-dvh bg-zinc-50" style={platformStyle}>
        <header className="bg-zinc-900 text-white">
          <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-1.5">
            <OxeLogo size="sm" />
            <span className="rounded bg-white/10 px-2 py-0.5 text-xs">Revenda</span>
            <span className="ml-auto hidden truncate text-sm text-white/60 sm:block">{me?.name}</span>
            <button onClick={() => setPassword(true)} className="ml-auto text-sm whitespace-nowrap text-white/70 hover:text-white sm:ml-0">
              Trocar senha
            </button>
            <button
              onClick={() => {
                resellerAuth.clear();
                router.replace('/revenda/entrar');
              }}
              className="text-sm text-white/70 hover:text-white"
            >
              Sair
            </button>
          </div>
        </header>
        <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-6">
          {error && <Alert>{error}</Alert>}
          {me && !me.mustChangePassword && (
            <>
              <Tiles
                items={[
                  { label: 'Clientes ativos', value: String(m.clients) },
                  { label: 'Você cobra por mês', value: brl(m.total), hint: 'Soma dos clientes ativos' },
                  { label: 'Você fica com', value: brl(m.reseller) },
                  { label: 'Parte da plataforma', value: brl(m.platform), hint: `Mínimo mais ${percent(me.commissionBps)} do que passar` },
                ]}
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-zinc-600">
                  Cobre o quanto quiser a partir de <strong>{brl(me.minPriceCents)}</strong> por loja, por mês. O sistema ainda não gera a cobrança.
                </p>
                <Button onClick={() => setCreating(true)}>+ Novo cliente</Button>
              </div>
              <TenantList tenants={tenants} onChanged={reload} />
            </>
          )}
        </main>
        {me && (me.mustChangePassword || password) && (
          <PasswordModal
            first={me.mustChangePassword}
            onClose={() => setPassword(false)}
            onDone={() => {
              setPassword(false);
              reload();
            }}
          />
        )}
        {creating && (
          <NewClientModal
            onClose={() => setCreating(false)}
            onDone={() => {
              setCreating(false);
              reload();
            }}
          />
        )}
      </div>
    </ClientsProvider>
  );
}
