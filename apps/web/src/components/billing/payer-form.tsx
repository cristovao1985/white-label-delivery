'use client';

import { useState } from 'react';
import { Alert, Button, Field, Input, Modal, Select } from '@/components/ui';
import type { Payer } from '@/lib/billing';
import { UFS } from '@/lib/platform';

const FIELDS = ['legalName', 'document', 'email', 'phone', 'zipCode', 'street', 'number', 'complement', 'district', 'city', 'state'] as const;

/** Dados de quem paga a mensalidade: o serviço de pagamento exige todos, menos o complemento. */
export function PayerModal({ title, payer, submitLabel = 'Salvar', onSave, onClose }: { title: string; payer: Payer; submitLabel?: string; onSave: (p: Payer) => Promise<void>; onClose: () => void }) {
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map((f) => [f, payer[f] ?? ''])) as Record<(typeof FIELDS)[number], string>);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: (typeof FIELDS)[number]) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  /** CEP de cidade pequena vem sem rua e bairro: só preenche o que vier. */
  async function lookup() {
    const cep = form.zipCode.replace(/\D/g, '');
    if (cep.length !== 8) return;
    const r: { erro?: unknown; logradouro?: string; bairro?: string; localidade?: string; uf?: string } | null = await fetch(`https://viacep.com.br/ws/${cep}/json/`)
      .then((x) => x.json())
      .catch(() => null);
    if (!r || r.erro) return;
    setForm((f) => ({ ...f, street: r.logradouro || f.street, district: r.bairro || f.district, city: r.localidade || f.city, state: r.uf || f.state }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave({ ...form, complement: form.complement.trim() || null });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="payer-form" disabled={busy}>
            {busy ? 'Salvando…' : submitLabel}
          </Button>
        </>
      }
    >
      <form id="payer-form" onSubmit={save} className="grid gap-4 sm:grid-cols-6">
        <p className="text-sm text-zinc-600 sm:col-span-6">Estes dados saem no Pix e no boleto da mensalidade. Todos são obrigatórios, menos o complemento.</p>
        <Field label="Nome completo ou razão social" className="sm:col-span-4">
          <Input value={form.legalName} onChange={set('legalName')} required minLength={2} maxLength={100} autoComplete="organization" />
        </Field>
        <Field label="CPF ou CNPJ" className="sm:col-span-2">
          <Input value={form.document} onChange={set('document')} required maxLength={20} autoCapitalize="characters" />
        </Field>
        <Field label="E-mail" className="sm:col-span-4">
          <Input type="email" value={form.email} onChange={set('email')} required maxLength={200} autoComplete="email" />
        </Field>
        <Field label="Telefone com DDD" className="sm:col-span-2">
          <Input type="tel" value={form.phone} onChange={set('phone')} required maxLength={20} autoComplete="tel-national" />
        </Field>
        <Field label="CEP" className="sm:col-span-2">
          <Input value={form.zipCode} onChange={set('zipCode')} onBlur={lookup} required inputMode="numeric" maxLength={9} autoComplete="postal-code" />
        </Field>
        <Field label="Rua" className="sm:col-span-4">
          <Input value={form.street} onChange={set('street')} required minLength={2} maxLength={100} />
        </Field>
        <Field label="Número" className="sm:col-span-2">
          <Input value={form.number} onChange={set('number')} required maxLength={15} placeholder="ou S/N" />
        </Field>
        <Field label="Complemento" className="sm:col-span-2">
          <Input value={form.complement} onChange={set('complement')} maxLength={100} />
        </Field>
        <Field label="Bairro" className="sm:col-span-2">
          <Input value={form.district} onChange={set('district')} required minLength={2} maxLength={60} />
        </Field>
        <Field label="Cidade" className="sm:col-span-4">
          <Input value={form.city} onChange={set('city')} required minLength={2} maxLength={60} />
        </Field>
        <Field label="UF" className="sm:col-span-2">
          <Select value={form.state} onChange={set('state')} required>
            <option value="">Escolha</option>
            {UFS.map((uf) => (
              <option key={uf}>{uf}</option>
            ))}
          </Select>
        </Field>
        {error && (
          <div className="sm:col-span-6">
            <Alert>{error}</Alert>
          </div>
        )}
      </form>
    </Modal>
  );
}
