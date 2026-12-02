'use client';

import { useEffect, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { platformAuth } from '@/lib/platform';
import type { SalesConfig } from '@/lib/sales';

const TEMPLATES = [
  { id: 'modulos', title: 'Módulos', text: 'Tudo o que o delivery precisa, em uma imagem.' },
  { id: 'comissao', title: 'Sem comissão', text: 'A conta da economia com os números da proposta.' },
  { id: 'marca', title: 'Sua marca', text: 'Delivery com o logo e o link da loja.' },
  { id: 'rotas', title: 'Rotas de entrega', text: 'O motoboy sai sabendo a ordem certa.' },
  { id: 'convite', title: 'Convite', text: 'Teste grátis e chamada para o WhatsApp.' },
] as const;

type Format = 'feed' | 'story';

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
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {TEMPLATES.map((t) => (
          <ImageCard key={t.id} template={t} format={format} c={c} />
        ))}
      </div>
    </div>
  );
}

function ImageCard({ template, format, c }: { template: (typeof TEMPLATES)[number]; format: Format; c: SalesConfig }) {
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    let objectUrl: string | null = null;
    fetch('/api/vendas/imagem', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${platformAuth.token ?? ''}` },
      body: JSON.stringify({ template: template.id, format, config: c }),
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
    // gera de novo ao trocar o formato ou em "Atualizar" (não a cada tecla do formulário)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template.id, format, version]);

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
