'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ImageField } from '@/components/menu/image-field';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { api, type Branding } from '@/lib/api';
import { applyBrandColors, useBrand } from '@/lib/brand';

type Form = { displayName: string; tagline: string; logoUrl: string; coverUrl: string; primaryColor: string; secondaryColor: string };

export default function BrandingPage() {
  const { branding, reload } = useBrand();
  if (!branding) return <p className="text-zinc-500">Carregando…</p>;
  return <BrandingForm branding={branding} reload={reload} />;
}

function BrandingForm({ branding, reload }: { branding: Branding; reload: () => Promise<void> }) {
  const [form, setForm] = useState<Form>({
    displayName: branding.displayName,
    tagline: branding.tagline ?? '',
    logoUrl: branding.logoUrl ?? '',
    coverUrl: branding.coverUrl ?? '',
    primaryColor: branding.primaryColor,
    secondaryColor: branding.secondaryColor,
  });
  const [msg, setMsg] = useState({ error: '', ok: '' });

  // pré-visualização ao vivo no próprio painel
  useEffect(() => {
    applyBrandColors(form);
  }, [form]);

  // ao sair da página sem salvar, volta para as últimas cores salvas
  const saved = useRef(branding);
  useEffect(() => {
    saved.current = branding;
  }, [branding]);
  useEffect(() => () => applyBrandColors(saved.current), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMsg({ error: '', ok: '' });
    try {
      await api<Branding>('/branding', {
        method: 'PUT',
        json: { ...form, tagline: form.tagline.trim() || null, logoUrl: form.logoUrl || null, coverUrl: form.coverUrl || null },
      });
      await reload();
      setMsg({ error: '', ok: 'Identidade visual salva!' });
    } catch (err) {
      setMsg({ error: (err as Error).message, ok: '' });
    }
  }

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[1fr_320px]">
      <form onSubmit={submit} className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Identidade visual</h1>
        <Card title="Marca">
          <div className="flex flex-col gap-4">
            <Field label="Nome exibido">
              <Input required value={form.displayName} onChange={set('displayName')} />
            </Field>
            <Field label="Frase da loja" hint={`Opcional. Aparece abaixo do nome no catálogo. ${form.tagline.length}/80`}>
              <Input value={form.tagline} maxLength={80} onChange={set('tagline')} placeholder="ex.: Feito com carinho, para adoçar seus dias." />
            </Field>
            <Field label="Logo" hint="Quadrado, de preferência PNG com fundo transparente. É reduzido para 512 px.">
              <ImageField kind="logo" value={form.logoUrl} onChange={(v) => setForm((f) => ({ ...f, logoUrl: v }))} />
            </Field>
            <Field label="Capa do catálogo" hint="Foto larga (ex.: fachada, mesa posta, seus produtos). Aparece no topo do catálogo.">
              <ImageField kind="cover" value={form.coverUrl} onChange={(v) => setForm((f) => ({ ...f, coverUrl: v }))} />
            </Field>
          </div>
        </Card>
        <Card title="Cores">
          <div className="grid gap-4 sm:grid-cols-2">
            {(['primaryColor', 'secondaryColor'] as const).map((k) => (
              <Field key={k} label={k === 'primaryColor' ? 'Cor principal (botões, destaques)' : 'Cor secundária (menu, rodapé)'}>
                <div className="flex items-center gap-2">
                  <input type="color" value={form[k]} onChange={set(k)} className="h-10 w-14 cursor-pointer rounded border border-zinc-300" />
                  <Input value={form[k]} onChange={set(k)} pattern="#[0-9A-Fa-f]{6}" className="w-32 font-mono" />
                </div>
              </Field>
            ))}
          </div>
        </Card>
        <Alert>{msg.error}</Alert>
        <Alert kind="success">{msg.ok}</Alert>
        <div>
          <Button>Salvar</Button>
        </div>
      </form>

      <aside className="flex flex-col gap-2">
        <span className="text-sm font-medium text-zinc-600">Prévia do catálogo</span>
        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
          <div
            className="h-28 bg-brand-secondary bg-cover bg-center"
            style={form.coverUrl ? { backgroundImage: `url(${form.coverUrl})` } : undefined}
          />
          <div className="-mt-8 flex flex-col items-center gap-2 px-4 pb-5">
            {form.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.logoUrl} alt="" className="h-16 w-16 rounded-2xl border-4 border-white bg-white object-contain shadow" />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border-4 border-white bg-brand text-2xl font-bold text-brand-contrast shadow">
                {form.displayName[0]}
              </div>
            )}
            <strong>{form.displayName}</strong>
            {form.tagline.trim() && <span className="-mt-2 text-center text-xs text-zinc-500">{form.tagline.trim()}</span>}
            <div className="mt-2 w-full rounded-xl border border-zinc-100 p-3 text-sm">
              <div className="flex justify-between">
                <span>X-Burger</span>
                <span className="font-medium">R$ 24,90</span>
              </div>
              <span className="text-xs text-zinc-500">Pão, hambúrguer 150g, queijo</span>
            </div>
            <button type="button" className="mt-2 w-full rounded-xl bg-brand py-2 text-sm font-medium text-brand-contrast">
              Ver sacola
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
