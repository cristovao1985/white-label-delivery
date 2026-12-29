'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input, Select, Textarea } from '@/components/ui';
import { CircleCheck } from 'lucide-react';
import { MENU_PLATFORMS, SEGMENTS, UFS } from '@/lib/platform';
import { SalesWhatsApp } from '@/components/site/sales';
import { CityNeighborhoods } from '@/components/city-neighborhoods';
import { ImageField } from '@/components/menu/image-field';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const EMPTY = {
  businessName: '',
  contactName: '',
  email: '',
  phone: '',
  city: '',
  state: 'PE',
  segment: '',
  storesCount: '1',
  message: '',
  logoUrl: '',
  menuPlatform: '',
  menuUrl: '',
  website: '',
};

/** Formulário "Solicitar acesso": não cria conta, só avisa a plataforma. */
export function SignupRequestForm() {
  const [form, setForm] = useState(EMPTY);
  const [neighborhoods, setNeighborhoods] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/public/signup-requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          storesCount: Number(form.storesCount) || 1,
          neighborhoods: neighborhoods.length ? neighborhoods : undefined,
          logoUrl: form.logoUrl || undefined,
          menuPlatform: form.menuPlatform || undefined,
          // sem cardápio online: não manda link
          menuUrl: form.menuPlatform && form.menuPlatform !== 'none' ? form.menuUrl.trim() || undefined : undefined,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(Array.isArray(body.message) ? body.message.join('\n') : (body.message ?? 'Não foi possível enviar. Tente de novo.'));
      }
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-zinc-200">
        <CircleCheck aria-hidden className="h-12 w-12 text-emerald-600" strokeWidth={1.5} />
        <h3 className="text-xl font-semibold">Recebemos sua solicitação!</h3>
        <p className="max-w-md text-zinc-600">
          Nossa equipe vai entrar em contato com <strong>{form.contactName.split(' ')[0]}</strong> pelo telefone ou e-mail informado para criar a conta
          da <strong>{form.businessName}</strong> e ajudar a montar o cardápio.
        </p>
        <SalesWhatsApp>Adiantar a conversa no WhatsApp</SalesWhatsApp>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-zinc-200 sm:grid-cols-2 sm:p-8">
      <Field label="Nome do negócio" className="sm:col-span-2">
        <Input required minLength={2} maxLength={120} value={form.businessName} onChange={set('businessName')} placeholder="ex.: Pizzaria do João" />
      </Field>
      <Field label="Seu nome">
        <Input required minLength={2} maxLength={120} value={form.contactName} onChange={set('contactName')} autoComplete="name" />
      </Field>
      <Field label="WhatsApp / telefone">
        <Input required inputMode="tel" value={form.phone} onChange={set('phone')} placeholder="(87) 98888-7777" autoComplete="tel" />
      </Field>
      <Field label="E-mail" className="sm:col-span-2">
        <Input required type="email" maxLength={200} value={form.email} onChange={set('email')} autoComplete="email" />
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-3">
        <Field label="Cidade">
          <Input required minLength={2} maxLength={80} value={form.city} onChange={(e) => {
            set('city')(e);
            setNeighborhoods([]);
          }} autoComplete="address-level2" />
        </Field>
        <Field label="UF">
          <Select value={form.state} onChange={(e) => {
            set('state')(e);
            setNeighborhoods([]);
          }}>
            {UFS.map((u) => (
              <option key={u}>{u}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
        <Field label="Segmento">
          <Input required minLength={2} maxLength={60} value={form.segment} onChange={set('segment')} list="segmentos-cadastro" placeholder="Escolha ou digite" />
          <datalist id="segmentos-cadastro">
            {SEGMENTS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <Field label="Lojas">
          <Input type="number" min={1} max={1000} value={form.storesCount} onChange={set('storesCount')} />
        </Field>
      </div>
      {/* o essencial fica à vista; o resto a equipe pode pedir na conversa */}
      <details className="group rounded-xl ring-1 ring-zinc-200 sm:col-span-2">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-medium">
          Adicionar logo, cardápio atual ou mensagem (opcional)
          <span aria-hidden className="text-xl leading-none text-zinc-400 transition group-open:rotate-45">+</span>
        </summary>
        <div className="grid gap-4 p-4 pt-0 sm:grid-cols-2">
          <Field label="Logo do negócio (opcional)" hint="Do computador ou do celular. Já entra na sua conta quando ela for criada." className="sm:col-span-2">
            <ImageField kind="logo" value={form.logoUrl} onChange={(v) => setForm((f) => ({ ...f, logoUrl: v }))} />
          </Field>
          <Field label="Já tem cardápio online?" hint="Com o link, trazemos seus produtos sem você digitar de novo">
            <Select value={form.menuPlatform} onChange={set('menuPlatform')}>
              <option value="">Escolha…</option>
              {MENU_PLATFORMS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
          {form.menuPlatform && form.menuPlatform !== 'none' ? (
            <Field label="Link do cardápio">
              <Input inputMode="url" maxLength={500} value={form.menuUrl} onChange={set('menuUrl')} placeholder="ex.: pedido.anota.ai/sualoja" autoCapitalize="none" />
            </Field>
          ) : (
            <div className="hidden sm:block" />
          )}
          <Field label="Quer contar mais alguma coisa? (opcional)" className="sm:col-span-2">
            <Textarea maxLength={1000} value={form.message} onChange={set('message')} placeholder="Ex.: já vendo pelo iFood e quero meu próprio site de pedidos" />
          </Field>
        </div>
      </details>
      <details className="group rounded-xl ring-1 ring-zinc-200 sm:col-span-2">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-medium">
          {neighborhoods.length ? `Bairros onde você entrega: ${neighborhoods.length}` : 'Marcar os bairros onde você entrega (opcional)'}
          <span aria-hidden className="text-xl leading-none text-zinc-400 transition group-open:rotate-45">+</span>
        </summary>
        <div className="flex flex-col gap-3 p-4 pt-0">
          <p className="text-sm text-zinc-600">Eles já entram na sua loja. A taxa de cada um você define depois.</p>
          <CityNeighborhoods city={form.city} state={form.state} value={neighborhoods} onChange={setNeighborhoods} />
        </div>
      </details>
      {/* armadilha para robôs: escondido de pessoas */}
      <input type="text" name="website" value={form.website} onChange={set('website')} tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      {error && (
        <div className="sm:col-span-2">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row sm:items-center">
        <Button disabled={sending} className="py-3 text-base">
          {sending ? 'Enviando…' : 'Quero na minha loja'}
        </Button>
        <p className="text-xs text-zinc-500">Sem compromisso. A conta é criada pela nossa equipe depois do contato.</p>
      </div>
    </form>
  );
}
