'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { api, auth } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ tenantSlug: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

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
          <Field label="Endereço do seu negócio" hint="O mesmo que você escolheu no cadastro, ex.: pizzaria-do-joao">
            <Input required value={form.tenantSlug} onChange={set('tenantSlug')} autoCapitalize="none" />
          </Field>
          <Field label="E-mail">
            <Input required type="email" value={form.email} onChange={set('email')} />
          </Field>
          <Field label="Senha">
            <Input required type="password" value={form.password} onChange={set('password')} />
          </Field>
          <Alert>{error}</Alert>
          <Button disabled={loading}>{loading ? 'Entrando…' : 'Entrar'}</Button>
        </form>
      </Card>
      <p className="text-center text-sm text-zinc-600">
        Ainda não tem conta?{' '}
        <Link href="/cadastro" className="font-medium text-brand">
          Criar meu delivery
        </Link>
      </p>
    </main>
  );
}
