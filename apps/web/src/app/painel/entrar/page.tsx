'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Checkbox, Field, Input, PasswordInput } from '@/components/ui';
import { InstallAppButton, useStandalone } from '@/components/install-app';
import { LoginShowcase } from '@/components/login-showcase';
import { api, auth } from '@/lib/api';
import { ordersHome } from '@/lib/whats-embed';
import { PLATFORM_LOGO_TEXT } from '@/lib/platform';

/** Login lembrado neste aparelho (nunca a senha). */
const SAVED_KEY = 'dwl.lastLogin';

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ login: '', password: '' });
  // o mesmo login e senha valem em mais de um negócio: a pessoa escolhe
  const [choices, setChoices] = useState<{ slug: string; name: string }[] | null>(null);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const standalone = useStandalone();

  // já logado (ex.: veio do "Área do lojista" do site): vai direto ao painel
  useEffect(() => {
    if (auth.token) router.replace(ordersHome());
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') as { login?: string } | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- preenche com o que ficou salvo neste aparelho
      if (saved) setForm((f) => ({ ...f, login: saved.login ?? '' }));
    } catch {
      /* dado salvo inválido: ignora */
    }
  }, [router]);

  async function enter(tenantSlug?: string) {
    setError('');
    setLoading(true);
    try {
      const { accessToken, choose } = await api<{ accessToken: string; choose?: undefined } | { accessToken?: undefined; choose: { slug: string; name: string }[] }>('/auth/login', {
        method: 'POST',
        json: { ...form, remember, ...(tenantSlug ? { tenantSlug } : {}) },
      });
      if (choose) return setChoices(choose);
      if (remember) localStorage.setItem(SAVED_KEY, JSON.stringify({ login: form.login.trim() }));
      else localStorage.removeItem(SAVED_KEY);
      auth.set(accessToken);
      router.replace(ordersHome());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void enter();
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="flex flex-1">
      <LoginShowcase />
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 p-6 lg:mx-0 lg:w-[clamp(28rem,38vw,38rem)] lg:max-w-none lg:flex-none lg:px-12">
        <h1 className="text-2xl font-semibold">{choices ? 'Em qual negócio?' : 'Entrar no painel'}</h1>
        <Card>
          {choices ? (
            <div className="flex flex-col gap-3">
              <p className="text-sm text-zinc-600">Seu acesso vale em mais de um negócio. Escolha onde entrar.</p>
              {choices.map((c) => (
                <Button key={c.slug} variant="ghost" className="min-h-12" disabled={loading} onClick={() => enter(c.slug)}>
                  {c.name}
                </Button>
              ))}
              {error && <Alert>{error}</Alert>}
              <button type="button" className="py-1 text-sm text-zinc-600 hover:underline" onClick={() => setChoices(null)}>
                Voltar
              </button>
            </div>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-4">
              <Field label="E-mail ou WhatsApp">
                <Input required value={form.login} onChange={set('login')} autoComplete="username" autoCapitalize="none" placeholder="voce@email.com ou (87) 99999-0000" />
              </Field>
              <Field label="Senha">
                <PasswordInput required value={form.password} onChange={set('password')} />
              </Field>
              <Checkbox label="Manter conectado neste aparelho" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              {!remember && <p className="-mt-2 text-xs text-zinc-500">Use em computador ou celular de outra pessoa: a sessão acaba em 12 horas e o aparelho não guarda seus dados.</p>}
              <Alert>{error}</Alert>
              <Button disabled={loading}>{loading ? 'Entrando…' : 'Entrar'}</Button>
              <Link href="/esqueci-senha" className="text-center text-sm text-zinc-600 hover:text-brand">
                Esqueci minha senha
              </Link>
            </form>
          )}
        </Card>
        {/* no app do lojista fica só o login (o site público é outro app) */}
        {!standalone && (
          <>
            <InstallAppButton
              appName={`${PLATFORM_LOGO_TEXT.replace(/[!.]+$/, '')} Lojista`}
              className="flex items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            />
            <p className="text-center text-sm text-zinc-600">
              Ainda não tem conta?{' '}
              <Link href="/para-empresas#solicitar" className="font-medium text-brand">
                Solicitar acesso
              </Link>
            </p>
          </>
        )}
      </main>
    </div>
  );
}
