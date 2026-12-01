'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input, PasswordInput } from '@/components/ui';
import { OxeLogo } from '@/components/site/oxe-logo';
import { platformApi, platformAuth, platformStyle } from '@/lib/platform';

export default function PlatformLoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { accessToken } = await platformApi<{ accessToken: string }>('/platform/auth/login', { method: 'POST', json: form });
      platformAuth.set(accessToken);
      router.replace('/plataforma');
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 p-6" style={platformStyle}>
      <div>
        <OxeLogo className="mb-3" />
        <h1 className="text-2xl font-semibold">Área da plataforma</h1>
      </div>
      <Card>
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
      </Card>
      <p className="text-center text-xs text-zinc-500">Acesso só para a equipe da plataforma. Lojistas entram em /entrar.</p>
    </main>
  );
}
