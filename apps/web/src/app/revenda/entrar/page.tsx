'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { OxeLogo } from '@/components/site/oxe-logo';
import { Alert, Button, Card, Field, Input, PasswordInput } from '@/components/ui';
import { platformStyle } from '@/lib/platform';
import { resellerApi, resellerAuth } from '@/lib/reseller';

export default function ResellerLoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (resellerAuth.token) router.replace('/revenda');
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { accessToken } = await resellerApi<{ accessToken: string }>('/reseller/auth/login', { method: 'POST', json: form });
      resellerAuth.set(accessToken);
      router.replace('/revenda');
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 p-6" style={platformStyle}>
      <div>
        <OxeLogo className="mb-3" />
        <h1 className="text-2xl font-semibold">Painel de revenda</h1>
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
      <p className="text-center text-xs text-zinc-500">Esqueceu a senha? Peça uma nova para a nossa equipe. Lojista entra em /painel/entrar.</p>
    </main>
  );
}
