'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { api, auth } from '@/lib/api';

const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState({ businessName: '', slug: '', ownerName: '', email: '', password: '' });
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { accessToken } = await api<{ accessToken: string }>('/auth/signup', { method: 'POST', json: form });
      auth.set(accessToken);
      router.replace('/painel/marca');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Crie seu delivery</h1>
      <Card>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Nome do negócio">
            <Input
              required
              value={form.businessName}
              onChange={(e) =>
                setForm({
                  ...form,
                  businessName: e.target.value,
                  slug: slugTouched ? form.slug : slugify(e.target.value),
                })
              }
            />
          </Field>
          <Field label="Endereço" hint={`Seu catálogo: ${form.slug || 'seu-negocio'}.suaplataforma.com.br`}>
            <Input
              required
              value={form.slug}
              onChange={(e) => {
                setSlugTouched(true);
                setForm({ ...form, slug: slugify(e.target.value) });
              }}
            />
          </Field>
          <Field label="Seu nome">
            <Input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
          </Field>
          <Field label="E-mail">
            <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Senha" hint="Mínimo de 8 caracteres">
            <Input
              required
              type="password"
              minLength={8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </Field>
          <Alert>{error}</Alert>
          <Button disabled={loading}>{loading ? 'Criando…' : 'Criar conta'}</Button>
        </form>
      </Card>
      <p className="text-center text-sm text-zinc-600">
        Já tem conta?{' '}
        <Link href="/entrar" className="font-medium text-brand">
          Entrar
        </Link>
      </p>
    </main>
  );
}
