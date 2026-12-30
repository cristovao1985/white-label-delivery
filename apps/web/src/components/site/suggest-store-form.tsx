'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CircleCheck } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { savedCity } from '@/lib/marketplace';
import { UFS } from '@/lib/platform';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const SMALL = ['a', 'as', 'da', 'das', 'de', 'do', 'dos', 'e', 'o', 'os'];

/** "pizzaria-do-ze" (o endereço que a pessoa tentou abrir) → "Pizzaria do Ze" */
const fromSlug = (slug: string) =>
  slug
    .slice(0, 60)
    .split('-')
    .filter(Boolean)
    .map((w, i) => (i && SMALL.includes(w) ? w : w[0].toLocaleUpperCase('pt-BR') + w.slice(1)))
    .join(' ');

/** Indicar uma loja: só os dados da loja, nada de quem indica. */
export function SuggestStoreForm() {
  const slug = useSearchParams().get('loja') ?? '';
  const [form, setForm] = useState({ name: /^[a-z0-9-]+$/.test(slug) ? fromSlug(slug) : '', city: '', state: 'PE', phone: '', website: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // a cidade que a pessoa já escolheu na vitrine
  useEffect(() => {
    const c = savedCity.get();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- só existe no navegador
    if (c) setForm((f) => (f.city ? f : { ...f, city: c.city, state: c.state }));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/public/store-suggestions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      }).catch(() => {
        throw new Error('Sem conexão. Confira a internet e tente de novo.');
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(Array.isArray(body.message) ? body.message.join('\n') : (body.message ?? 'Não foi possível enviar. Tente de novo.'));
      }
      setSent(form.name.trim());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-zinc-200">
        <CircleCheck aria-hidden className="h-12 w-12 text-emerald-600" strokeWidth={1.5} />
        <h2 className="text-xl font-semibold">Valeu pela indicação!</h2>
        <p className="max-w-md text-zinc-600">
          Anotamos <strong>{sent}</strong>. Vamos tentar trazer essa loja para cá.
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          <Link href="/" className="inline-flex min-h-11 items-center rounded-xl bg-brand px-5 font-semibold text-brand-contrast hover:brightness-95">
            Ver lojas da cidade
          </Link>
          <Button
            variant="ghost"
            className="min-h-11"
            onClick={() => {
              setForm((f) => ({ ...f, name: '', phone: '' }));
              setSent('');
            }}
          >
            Indicar outra
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-zinc-200 sm:p-8">
      <Field label="Nome da loja">
        <Input required minLength={2} maxLength={120} value={form.name} onChange={set('name')} placeholder="ex.: Pizzaria do João" />
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-3">
        <Field label="Cidade">
          <Input required minLength={2} maxLength={80} value={form.city} onChange={set('city')} autoComplete="address-level2" />
        </Field>
        <Field label="Estado">
          <Select value={form.state} onChange={set('state')}>
            {UFS.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="WhatsApp da loja (opcional)" hint="Se você souber. Ajuda a gente a falar com ela mais rápido.">
        <Input inputMode="tel" maxLength={20} value={form.phone} onChange={set('phone')} placeholder="(87) 98888-7777" autoComplete="off" />
      </Field>
      {/* armadilha para robôs: escondido de pessoas */}
      <input type="text" name="website" value={form.website} onChange={set('website')} tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {error && <Alert>{error}</Alert>}
      <Button disabled={sending} className="py-3 text-base">
        {sending ? 'Enviando…' : 'Indicar esta loja'}
      </Button>
    </form>
  );
}
