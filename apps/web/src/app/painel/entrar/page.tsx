'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input, PasswordInput } from '@/components/ui';
import { InstallAppButton, useStandalone } from '@/components/install-app';
import { api, auth } from '@/lib/api';
import { PLATFORM_LOGO_TEXT } from '@/lib/platform';

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ tenantSlug: '', login: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const standalone = useStandalone();

  // já logado (ex.: veio do "Área do lojista" do site): vai direto ao painel
  useEffect(() => {
    if (auth.token) router.replace('/painel/pedidos');
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { accessToken } = await api<{ accessToken: string }>('/auth/login', { method: 'POST', json: form });
      auth.set(accessToken);
      router.replace('/painel/pedidos');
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
