'use client';

import { useEffect, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { Field, Input, Textarea } from '@/components/ui';
import { platformAuth } from '@/lib/platform';
import type { SalesConfig } from '@/lib/sales';

const TEMPLATES = [
  { id: 'modulos', title: 'Módulos', text: 'Tudo o que o delivery precisa, em uma imagem.' },
  { id: 'comissao', title: 'Sem comissão', text: 'A conta da economia com os números da proposta.' },
  { id: 'marca', title: 'Sua marca', text: 'Delivery com o logo e o link da loja.' },
  { id: 'rotas', title: 'Rotas de entrega', text: 'O motoboy sai sabendo a ordem certa.' },
  { id: 'convite', title: 'Convite', text: 'Teste grátis e chamada para o WhatsApp.' },
];

type Format = 'feed' | 'story';
type Template = { id: string; title: string; text: string };

interface CustomArt {
  title: string;
  body: string;
  footer: string;
  theme: 'amarelo' | 'preto' | 'branco';
}

const CUSTOM_KEY = 'oxe.sales.custom';
const CUSTOM_DEFAULT: CustomArt = {
  title: 'Seu delivery sem comissão',
  body: 'Cardápio com a sua marca e pedidos direto no seu WhatsApp.\n- Sem taxa por pedido\n- Rotas para o motoboy\n- Teste grátis',
  footer: '',
  theme: 'amarelo',
};
const THEMES: { id: CustomArt['theme']; label: string; swatch: string }[] = [
  { id: 'amarelo', label: 'Amarelo', swatch: 'bg-[#FFCC00]' },
  { id: 'preto', label: 'Preto', swatch: 'bg-zinc-900' },
  { id: 'branco', label: 'Branco', swatch: 'bg-white ring-1 ring-zinc-300' },
];

/**
 * Imagens para atrair empresas (Instagram, status e conversa no WhatsApp).
 * Geradas no servidor com os dados do kit de vendas (contato, teste grátis, conta de economia).
 */
export function SalesImages({ c }: { c: SalesConfig }) {
  const [format, setFormat] = useState<Format>('feed');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200">
        <span className="text-sm font-medium text-zinc-700">Formato</span>
        {(
          [
            ['feed', 'Feed (1080×1350)'],
            ['story', 'Stories e status (1080×1920)'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFormat(id)}
            className={`rounded-full px-3 py-1.5 text-sm ${format === id ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
          >
            {label}
          </button>
        ))}
        <p className="w-full text-xs text-zinc-500">As imagens usam o seu contato e a conta de economia do formulário. Mudou algo? Toque em Atualizar.</p>
      </div>
      <CustomArtEditor format={format} c={c} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {TEMPLATES.map((t) => (
          <ImageCard key={t.id} template={t} format={format} c={c} />
        ))}
      </div>
    </div>
  );
}

/** "Crie a sua": título, texto e rodapé livres, com a logo, o contato e o QR do WhatsApp. */
function CustomArtEditor({ format, c }: { format: Format; c: SalesConfig }) {
  const [draft, setDraft] = useState<CustomArt>(CUSTOM_DEFAULT);
  const [applied, setApplied] = useState<CustomArt>(CUSTOM_DEFAULT);

  // o último texto fica salvo neste navegador
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? 'null') as Partial<CustomArt> | null;
      if (saved) {
        const v = { ...CUSTOM_DEFAULT, ...saved };
        // eslint-disable-next-line react-hooks/set-state-in-effect -- carrega o texto salvo neste navegador
        setDraft(v);
        setApplied(v);
      }
    } catch {
      /* salvo inválido: usa o exemplo */
    }
  }, []);

  // gera de novo quando a pessoa para de digitar
  useEffect(() => {
    const t = setTimeout(() => {
      setApplied(draft);
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(draft));
    }, 800);
    return () => clearTimeout(t);
  }, [draft]);

  const set = (k: 'title' | 'body' | 'footer') => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  return (
    <section className="grid gap-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-zinc-200 md:grid-cols-[1fr_minmax(0,22rem)]">
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="font-semibold">Crie a sua</h3>
          <p className="text-xs text-zinc-500">Escreva o que quiser. A imagem já sai com a logo, o seu contato e o QR do WhatsApp.</p>
        </div>
        <Field label="Título">
          <Input value={draft.title} onChange={set('title')} maxLength={140} placeholder="Ex.: Seu delivery sem comissão" />
        </Field>
        <Field label="Texto" hint='Cada linha vira um parágrafo. Comece a linha com "-" para virar item com check.'>
          <Textarea className="w-full" rows={5} value={draft.body} onChange={set('body')} maxLength={600} />
        </Field>
        <Field label="Rodapé" hint="Em branco: usa o seu nome do formulário">
          <Input value={draft.footer} onChange={set('footer')} maxLength={80} placeholder="Ex.: Fale comigo e teste grátis" />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-zinc-700">Cor</span>
          {THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => setDraft((d) => ({ ...d, theme: t.id }))}
              className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-sm ${draft.theme === t.id ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'}`}
            >
              <span className={`h-4 w-4 rounded-full ${t.swatch}`} />
              {t.label}
            </button>
          ))}
          <button onClick={() => setDraft(CUSTOM_DEFAULT)} className="ml-auto text-xs text-zinc-500 underline">
            voltar ao exemplo
          </button>
        </div>
      </div>
      <ImageCard template={{ id: 'livre', title: 'Sua arte', text: 'Atualiza sozinha enquanto você escreve.' }} format={format} c={c} custom={applied} />
    </section>
  );
}

function ImageCard({ template, format, c, custom }: { template: Template; format: Format; c: SalesConfig; custom?: CustomArt }) {
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const customKey = custom ? JSON.stringify(custom) : '';

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    fetch('/api/vendas/imagem', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${platformAuth.token ?? ''}` },
      body: JSON.stringify({ template: template.id, format, config: c, custom }),
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 401 ? 'Entre de novo na plataforma' : 'Não foi possível gerar a imagem');
        const b = await r.blob();
        if (!alive) return;
        objectUrl = URL.createObjectURL(b);
        setBlob(b);
        setUrl(objectUrl);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // gera de novo ao trocar o formato, o texto da arte livre ou em "Atualizar" (não a cada tecla do formulário)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template.id, format, version, customKey]);

  const fileName = `oxe-${template.id}-${format}.png`;

  async function share() {
    if (!blob) return;
    const file = new File([blob], fileName, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => undefined);
    else download();
  }
  function download() {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  }

  return (
    <article className="flex flex-col gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-zinc-200">
      <div className={`flex items-center justify-center overflow-hidden rounded-xl bg-zinc-100 ${format === 'story' ? 'aspect-[9/16]' : 'aspect-[4/5]'}`}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={template.title} className="h-full w-full object-contain" />
        ) : (
          <span className="text-sm text-zinc-400">{error || 'Gerando…'}</span>
        )}
      </div>
      <div>
        <p className="font-semibold">{template.title}</p>
        <p className="text-xs text-zinc-500">{template.text}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={download} disabled={!url} className="flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          <Download className="h-4 w-4" /> Baixar
        </button>
        <button onClick={share} disabled={!blob} className="flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-sm disabled:opacity-50">
          <Share2 className="h-4 w-4" /> Compartilhar
        </button>
        <button onClick={() => setVersion((v) => v + 1)} className="ml-auto rounded-lg px-2 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100">
          Atualizar
        </button>
      </div>
    </article>
  );
}
