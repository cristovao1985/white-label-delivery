'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { api, auth } from '@/lib/api';

function ResetPassword() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [valid, setValid] = useState<boolean | null>(token ? null : false);
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // confere o link antes de pedir a senha (expirado ou já usado)
  useEffect(() => {
    if (!token) return;
    api<{ valid: boolean }>(`/auth/reset-password?token=${encodeURIComponent(token)}`)
      .then((r) => setValid(r.valid))
      .catch(() => setValid(false));
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) return setError('As senhas não são iguais');
    setLoading(true);
    try {
      const { accessToken } = await api<{ accessToken: string }>('/auth/reset-password', { method: 'POST', json: { token, password: form.password } });
      auth.set(accessToken);
      router.replace('/painel/pedidos');
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Criar nova senha</h1>
      <Card>
        {valid === null && <p className="text-sm text-zinc-500">Conferindo o link…</p>}
        {valid === false && (
          <div className="flex flex-col gap-3 text-sm">
            <Alert>Este link expirou ou já foi usado.</Alert>
            <Link href="/esqueci-senha" className="font-medium text-brand">
              Pedir um novo link
            </Link>
          </div>
        )}
        {valid && (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <Field label="Nova senha" hint="Pelo menos 8 caracteres">
              <Input
                required
                type="password"
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                autoComplete="new-password"
                autoFocus
              />
            </Field>
            <Field label="Repita a nova senha">
              <Input required type="password" minLength={8} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} autoComplete="new-password" />
            </Field>
            {error && <Alert>{error}</Alert>}
            <Button disabled={loading}>{loading ? 'Salvando…' : 'Salvar e entrar'}</Button>
          </form>
        )}
      </Card>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPassword />
    </Suspense>
  );
}
