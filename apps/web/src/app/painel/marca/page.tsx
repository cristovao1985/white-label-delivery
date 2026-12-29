'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Sparkles } from 'lucide-react';
import { CoverMaker } from '@/components/brand/cover-maker';
import { ImageField } from '@/components/menu/image-field';
import { Alert, Button, Card, Checkbox, Field, Input } from '@/components/ui';
import { api, type Branding } from '@/lib/api';
import { applyBrandColors, useBrand } from '@/lib/brand';

type Form = {
  displayName: string;
  tagline: string;
  logoUrl: string;
  coverUrl: string;
  primaryColor: string;
  secondaryColor: string;
  menuLayout: 'list' | 'grid';
  showPromos: boolean;
  showPopular: boolean;
};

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
    menuLayout: branding.menuLayout ?? 'list',
    showPromos: branding.showPromos ?? true,
    showPopular: branding.showPopular ?? true,
  });
  const [msg, setMsg] = useState({ error: '', ok: '' });
  const [makingCover, setMakingCover] = useState(false);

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
            <div className="-mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-brand/5 p-3">
              <Sparkles aria-hidden className="h-4 w-4 shrink-0 text-brand" />
              <span className="min-w-0 flex-1 text-xs text-zinc-600">
                {form.coverUrl ? 'Quer outra? Monte uma capa com as fotos do seu cardápio e as cores da marca.' : 'Sem foto de capa? Monte uma com as fotos do seu cardápio e as cores da marca.'}
              </span>
              <Button type="button" variant="ghost" className="py-1.5 text-xs" onClick={() => setMakingCover(true)}>
                Criar capa
              </Button>
            </div>
          </div>
        </Card>
        <Card title="Aparência do cardápio">
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {LAYOUTS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, menuLayout: l.id }))}
                  aria-pressed={form.menuLayout === l.id}
                  className={`flex gap-3 rounded-xl p-3 text-left ring-1 transition ${
                    form.menuLayout === l.id ? 'bg-brand/5 ring-2 ring-brand' : 'bg-white ring-zinc-200 hover:ring-zinc-400'
                  }`}
                >
                  <LayoutSketch kind={l.id} />
                  <span className="min-w-0">
                    <span className="block font-medium">{l.label}</span>
                    <span className="block text-xs text-zinc-500">{l.hint}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-zinc-700">Destaques no topo do cardápio</span>
              <Checkbox
                label="Promoções (produtos com preço promocional ou selo Promoção)"
                checked={form.showPromos}
                onChange={(e) => setForm((f) => ({ ...f, showPromos: e.target.checked }))}
              />
              <Checkbox
                label="Mais pedidos (os mais vendidos da loja nos últimos 60 dias)"
                checked={form.showPopular}
                onChange={(e) => setForm((f) => ({ ...f, showPopular: e.target.checked }))}
              />
            </div>
            <p className="text-xs text-zinc-500">
              Vale para todas as lojas da marca. Na grade, cada categoria usa a foto que você escolher no Cardápio ou, sem foto, a do primeiro produto.
            </p>
          </div>
        </Card>
        <Card title="Cores">
          <div className="grid gap-4 sm:grid-cols-2">
            {(['primaryColor', 'secondaryColor'] as const).map((k) => (
              <Field key={k} label={k === 'primaryColor' ? 'Cor principal' : 'Cor secundária'} hint={k === 'primaryColor' ? 'Botões, links e chaves ligadas, no cardápio e no painel.' : 'Topo do cardápio sem capa, categoria sem foto e aba selecionada no painel.'}>
                <div className="flex items-center gap-2">
                  <input type="color" value={form[k]} onChange={set(k)} className="h-10 w-14 cursor-pointer rounded border border-zinc-300" />
                  <Input value={form[k]} onChange={set(k)} pattern="#[0-9A-Fa-f]{6}" className="w-32 font-mono" />
                </div>
              </Field>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4 text-sm" aria-hidden>
            <span className="mr-1 text-zinc-600">Como fica:</span>
            <span className="rounded-lg bg-brand px-3 py-1.5 font-medium text-brand-contrast">Botão</span>
            <span className="rounded-full bg-selected px-3 py-1 text-selected-contrast">Aba selecionada</span>
            <span className="px-1 font-medium text-brand">Link</span>
          </div>
          <p className="mt-3 text-xs text-zinc-500">O menu do painel fica sempre escuro. Se a cor for clara demais, os links e as letras se ajustam para dar leitura.</p>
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

      {/* fora do formulário: Enter nos campos da capa não salva a identidade visual */}
      {makingCover && (
        <CoverMaker
          brand={form}
          onClose={() => setMakingCover(false)}
          onUse={(url) => {
            setForm((f) => ({ ...f, coverUrl: url }));
            setMakingCover(false);
            setMsg({ error: '', ok: 'Capa criada. Clique em Salvar para publicar.' });
          }}
        />
      )}
    </div>
  );
}

const LAYOUTS: { id: 'list' | 'grid'; label: string; hint: string }[] = [
  { id: 'list', label: 'Lista', hint: 'Categorias e produtos numa página só.' },
  { id: 'grid', label: 'Categorias em grade', hint: 'Cartões com foto; tocar abre a categoria.' },
];

/** Desenho simples de cada formato (só visual). */
function LayoutSketch({ kind }: { kind: 'list' | 'grid' }) {
  return (
    <span aria-hidden className="flex h-16 w-12 shrink-0 flex-col gap-1 rounded-md bg-zinc-100 p-1 ring-1 ring-zinc-200">
      {kind === 'list' ? (
        <>
          <span className="h-1.5 w-6 rounded bg-zinc-300" />
          {[0, 1, 2].map((i) => (
            <span key={i} className="flex gap-0.5">
              <span className="h-2.5 flex-1 rounded-sm bg-white" />
              <span className="h-2.5 w-2.5 rounded-sm bg-zinc-300" />
            </span>
          ))}
          <span className="h-1.5 w-5 rounded bg-zinc-300" />
          <span className="h-2.5 rounded-sm bg-white" />
        </>
      ) : (
        <span className="grid flex-1 grid-cols-2 gap-1">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="rounded-sm bg-zinc-300" />
          ))}
        </span>
      )}
    </span>
  );
}
