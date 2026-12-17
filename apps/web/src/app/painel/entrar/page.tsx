'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Checkbox, Field, Input, PasswordInput } from '@/components/ui';
import { InstallAppButton, useStandalone } from '@/components/install-app';
import { api, auth } from '@/lib/api';
import { ordersHome } from '@/lib/whats-embed';
import { PLATFORM_LOGO_TEXT } from '@/lib/platform';

/** Endereço do negócio e login lembrados neste aparelho (nunca a senha). */
const SAVED_KEY = 'dwl.lastLogin';

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ tenantSlug: '', login: '', password: '' });
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const standalone = useStandalone();

  // já logado (ex.: veio do "Área do lojista" do site): vai direto ao painel
  useEffect(() => {
    if (auth.token) router.replace(ordersHome());
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? 'null') as { tenantSlug?: string; login?: string } | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- preenche com o que ficou salvo neste aparelho
      if (saved) setForm((f) => ({ ...f, tenantSlug: saved.tenantSlug ?? '', login: saved.login ?? '' }));
    } catch {
      /* dado salvo inválido: ignora */
    }
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { accessToken } = await api<{ accessToken: string }>('/auth/login', { method: 'POST', json: { ...form, remember } });
      if (remember) localStorage.setItem(SAVED_KEY, JSON.stringify({ tenantSlug: form.tenantSlug.trim(), login: form.login.trim() }));
      else localStorage.removeItem(SAVED_KEY);
      auth.set(accessToken);
      router.replace(ordersHome());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Entrar no painel</h1>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Endereço do seu negócio" hint="Enviado pela nossa equipe junto com o acesso, ex.: pizzaria-do-joao">
            <Input required value={form.tenantSlug} onChange={set('tenantSlug')} autoCapitalize="none" />
          </Field>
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
  );
}
