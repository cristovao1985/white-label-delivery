'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [form, setForm] = useState({ tenantSlug: '', email: '' });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api('/auth/forgot-password', { method: 'POST', json: { tenantSlug: form.tenantSlug.trim().toLowerCase(), email: form.email.trim() } });
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Esqueci minha senha</h1>
      <Card>
        {sent ? (
          <div className="flex flex-col gap-3 text-sm text-zinc-700">
            <p>
              Se o endereço e o e-mail estiverem certos, enviamos um link para <strong>{form.email}</strong>. Ele vale por 1 hora.
            </p>
            <p className="text-zinc-500">Não chegou? Confira a caixa de spam ou peça ajuda para a equipe da plataforma.</p>
            <Button variant="ghost" onClick={() => setSent(false)}>
              Enviar de novo
            </Button>
          </div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <p className="text-sm text-zinc-600">Enviamos um link por e-mail para você criar uma nova senha.</p>
            <Field label="Endereço do seu negócio" hint="O mesmo do login, ex.: pizzaria-do-joao">
              <Input required value={form.tenantSlug} onChange={(e) => setForm({ ...form, tenantSlug: e.target.value })} autoCapitalize="none" />
            </Field>
            <Field label="E-mail">
              <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />
            </Field>
            <p className="text-xs text-zinc-500">Entra pelo WhatsApp e não tem e-mail? Fale com a nossa equipe: a gente redefine a sua senha e manda pelo WhatsApp.</p>
            {error && <Alert>{error}</Alert>}
            <Button disabled={loading}>{loading ? 'Enviando…' : 'Enviar link'}</Button>
          </form>
        )}
      </Card>
      <p className="text-center text-sm">
        {/* link comum: o login carrega com o manifesto do app do lojista */}
        <a href="/painel/entrar" className="font-medium text-brand">
          Voltar para o login
        </a>
      </p>
    </main>
  );
}
