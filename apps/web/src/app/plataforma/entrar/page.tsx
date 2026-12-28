'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input, PasswordInput } from '@/components/ui';
import { InstallAppButton } from '@/components/install-app';
import { OxeLogo } from '@/components/site/oxe-logo';
import { ApiError } from '@/lib/api';
import { platformApi, platformAuth, platformStyle } from '@/lib/platform';
import { PLATFORM_APP_NAME } from '@/lib/platform-app';

type Entered = { accessToken: string; challenge?: undefined };

export default function PlatformLoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: '', password: '' });
  // passe de 5 minutos entre a senha certa e o código do celular
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const ready = recovery ? code.replace(/[^a-z2-7]/gi, '').length === 10 : code.length === 6;

  function enter({ accessToken }: Entered) {
    platformAuth.set(accessToken);
    router.replace('/plataforma');
  }
  function restart(message = '') {
    setChallenge('');
    setCode('');
    setRecovery(false);
    setForm((f) => ({ ...f, password: '' }));
    setError(message);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const r = await platformApi<Entered | { challenge: string }>('/platform/auth/login', { method: 'POST', json: form });
      if (!r.challenge) return enter(r as Entered);
      setChallenge(r.challenge);
    } catch (err) {
      setError((err as Error).message);
    }
    setLoading(false);
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    if (!ready || loading) return;
    setError('');
    setLoading(true);
    try {
      return enter(await platformApi<Entered>('/platform/auth/login/code', { method: 'POST', json: { challenge, code } }));
    } catch (err) {
      // o passe venceu: volta para a senha
      if (err instanceof ApiError && err.status === 401) restart(err.message);
      else setError((err as Error).message);
      setCode('');
    }
    setLoading(false);
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 p-6" style={platformStyle}>
      <div>
        <OxeLogo className="mb-3" />
        <h1 className="text-2xl font-semibold">{challenge ? 'Confirme que é você' : 'Área da plataforma'}</h1>
      </div>
      <Card>
        {challenge ? (
          <form onSubmit={submitCode} className="flex flex-col gap-4">
            <p className="text-sm text-zinc-600">
              {recovery ? 'Digite um dos códigos de recuperação que você guardou. Cada um só funciona uma vez.' : 'Abra o aplicativo autenticador no celular e digite o código de 6 dígitos.'}
            </p>
            <Field label={recovery ? 'Código de recuperação' : 'Código de 6 dígitos'}>
              <Input
                key={String(recovery)}
                autoFocus
                required
                autoComplete="one-time-code"
                inputMode={recovery ? 'text' : 'numeric'}
                placeholder={recovery ? 'XXXXX-XXXXX' : '000000'}
                value={code}
                onChange={(e) => setCode(recovery ? e.target.value.toUpperCase().slice(0, 12) : e.target.value.replace(/\D/g, '').slice(0, 6))}
                className={`h-14 text-center font-semibold tabular-nums ${recovery ? 'text-xl tracking-wider' : 'text-2xl tracking-[0.3em]'}`}
              />
            </Field>
            {error && <Alert>{error}</Alert>}
            <Button disabled={!ready || loading}>{loading ? 'Conferindo…' : 'Entrar'}</Button>
            <div className="flex flex-wrap justify-between gap-x-4 text-sm">
              <button type="button" className="py-2 text-zinc-500 hover:underline" onClick={() => restart()}>
                Voltar
              </button>
              <button
                type="button"
                className="py-2 font-medium hover:underline"
                onClick={() => {
                  setRecovery(!recovery);
                  setCode('');
                  setError('');
                }}
              >
                {recovery ? 'Usar o aplicativo' : 'Estou sem o celular'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Field label="E-mail">
              <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="username" />
            </Field>
            <Field label="Senha">
              <PasswordInput required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" />
            </Field>
            {error && <Alert>{error}</Alert>}
            <Button disabled={loading}>{loading ? 'Entrando…' : 'Entrar'}</Button>
          </form>
        )}
      </Card>
      <InstallAppButton appName={PLATFORM_APP_NAME} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-800" />
      <p className="text-center text-xs text-zinc-500">Acesso só para a equipe da plataforma. Lojistas entram em /painel/entrar.</p>
    </main>
  );
}
