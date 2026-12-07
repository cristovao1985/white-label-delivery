'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Repeat } from 'lucide-react';
import { fileToDataUrl } from '@/components/menu/image-field';
import { Alert, Button, Field, Input, Modal } from '@/components/ui';
import { api, auth, type Menu, type StoreSummary } from '@/lib/api';
import { COVER_LIMITS, COVER_TEMPLATES, type CoverRequest, type CoverTemplate } from '@/lib/cover';

interface Brand {
  displayName: string;
  tagline: string;
  logoUrl: string;
  primaryColor: string;
  secondaryColor: string;
}

/**
 * "Criar capa": a loja escolhe o modelo, o texto, as fotos do cardápio e as cores;
 * a imagem é gerada em /api/capa e volta como uma capa enviada (JPEG), pronta para salvar.
 */
export function CoverMaker({ brand, onUse, onClose }: { brand: Brand; onUse: (dataUrl: string) => void; onClose: () => void }) {
  const [template, setTemplate] = useState<CoverTemplate>('fotos');
  const [title, setTitle] = useState(() => (brand.tagline.trim().length <= COVER_LIMITS.title && brand.tagline.trim()) || 'Peça pelo nosso cardápio');
  const [subtitle, setSubtitle] = useState('');
  const [swap, setSwap] = useState(false);
  const [photos, setPhotos] = useState<{ id: string; name: string; url: string }[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const lastUrl = useRef<string | null>(null);

  // fotos dos produtos do cardápio (da primeira loja ativa)
  useEffect(() => {
    let alive = true;
    api<StoreSummary[]>('/stores')
      .then((s) => {
        const store = s.find((x) => x.isActive) ?? s[0];
        return store ? api<Menu>(`/stores/${store.id}/menu`) : null;
      })
      .then((m) => {
        if (!alive || !m) return;
        const seen = new Set<string>();
        const list = m.categories.flatMap((c) =>
          c.products.filter((p) => p.imageUrl && p.showInCatalog && !seen.has(p.imageUrl) && seen.add(p.imageUrl)).map((p) => ({ id: p.id, name: p.name, url: p.imageUrl! })),
        );
        setPhotos(list);
        setPicked(list.slice(0, 3).map((p) => p.id));
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  const max = COVER_TEMPLATES.find((t) => t.id === template)!.photos;
  const chosen = picked.slice(0, max);
  const [primary, secondary] = swap ? [brand.secondaryColor, brand.primaryColor] : [brand.primaryColor, brand.secondaryColor];
  // o pedido vira texto: só muda (e gera de novo) quando algo muda de fato
  const request: CoverRequest = { template, title, subtitle, primary, secondary, images: chosen.map((id) => photos.find((p) => p.id === id)?.url ?? '').filter(Boolean) };
  const requestKey = JSON.stringify(request);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/capa', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
          body: requestKey,
        });
        if (!res.ok) throw new Error(res.status === 401 ? 'Sessão expirada. Entre de novo.' : 'Não foi possível gerar a capa');
        const blob = await res.blob();
        if (!alive) return;
        const url = URL.createObjectURL(blob);
        if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
        lastUrl.current = url;
        setPreview({ url, blob });
        setError('');
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    }, 450);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [requestKey]);

  useEffect(() => () => void (lastUrl.current && URL.revokeObjectURL(lastUrl.current)), []);

  /** tocar numa foto: tira, ou põe no fim (no modelo de 1 foto, troca) */
  function toggle(id: string) {
    setPicked((list) => {
      const cur = list.slice(0, max);
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      return max === 1 ? [id] : [...cur, id].slice(-max);
    });
  }

  async function use() {
    if (!preview) return;
    setSaving(true);
    try {
      onUse(await fileToDataUrl(new File([preview.blob], 'capa.png', { type: 'image/png' }), 'cover'));
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title="Criar capa"
      onClose={onClose}
      wide
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={use} disabled={!preview || loading || saving}>
            {saving ? 'Preparando…' : 'Usar como capa'}
          </Button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-zinc-700">Modelo</span>
            <div className="grid gap-2 sm:grid-cols-3">
              {COVER_TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplate(t.id)}
                  aria-pressed={template === t.id}
                  className={`rounded-xl p-3 text-left ring-1 transition ${template === t.id ? 'bg-brand/5 ring-2 ring-brand' : 'bg-white ring-zinc-200 hover:ring-zinc-400'}`}
                >
                  <span className="block text-sm font-medium">{t.label}</span>
                  <span className="block text-xs text-zinc-500">{t.hint}</span>
                </button>
              ))}
            </div>
          </div>
          <Field label="Texto principal" hint={`${title.length}/${COVER_LIMITS.title}`}>
            <Input value={title} maxLength={COVER_LIMITS.title} onChange={(e) => setTitle(e.target.value)} placeholder="ex.: O melhor hambúrguer da cidade" />
          </Field>
          <Field label="Texto menor" hint={`Opcional. ${subtitle.length}/${COVER_LIMITS.subtitle}`}>
            <Input value={subtitle} maxLength={COVER_LIMITS.subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="ex.: Entrega grátis acima de R$ 50" />
          </Field>
          {max > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-zinc-700">
                {max === 1 ? 'Foto (toque para escolher)' : `Fotos (até ${max}, na ordem que você tocar)`}
              </span>
              {photos.length ? (
                <ul className="grid max-h-56 grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6">
                  {photos.map((p) => {
                    const n = chosen.indexOf(p.id);
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => toggle(p.id)}
                          title={p.name}
                          aria-pressed={n >= 0}
                          className={`relative block aspect-square w-full overflow-hidden rounded-lg ring-2 transition ${n >= 0 ? 'ring-brand' : 'ring-transparent opacity-80 hover:opacity-100'}`}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={p.url} alt={p.name} loading="lazy" className="h-full w-full object-cover" />
                          {n >= 0 && (
                            <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-brand-contrast shadow">
                              {max === 1 ? <Check className="h-3 w-3" /> : n + 1}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-zinc-500">Nenhum produto com foto no cardápio ainda. Sem foto, a capa usa a cor da marca.</p>
              )}
            </div>
          )}
          <div>
            <Button type="button" variant="ghost" className="py-1.5 text-xs" onClick={() => setSwap((s) => !s)}>
              <Repeat aria-hidden className="h-3.5 w-3.5" /> Inverter as cores
            </Button>
          </div>
          <Alert>{error}</Alert>
        </div>

        <div className="flex flex-col gap-4">
          <CoverFrame label="No celular" ratio="aspect-[2/1]" url={preview?.url} loading={loading} brand={brand} />
          <CoverFrame label="No computador" ratio="aspect-[3/1]" url={preview?.url} loading={loading} brand={brand} />
          <p className="text-xs text-zinc-500">Depois de usar, clique em Salvar para publicar. Você pode refazer a capa quando quiser.</p>
        </div>
      </div>
    </Modal>
  );
}

/** Prévia no corte do catálogo, com a logo e o nome no canto (como o cliente vê). */
function CoverFrame({ label, ratio, url, loading, brand }: { label: string; ratio: string; url?: string; loading: boolean; brand: Brand }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-medium text-zinc-500">{label}</span>
      <div className={`relative overflow-hidden rounded-xl bg-zinc-100 ${ratio}`}>
        {url && <div className={`h-full w-full bg-cover bg-center transition ${loading ? 'opacity-60' : ''}`} style={{ backgroundImage: `url(${url})` }} />}
        {!url && <div className="flex h-full items-center justify-center text-xs text-zinc-400">Gerando…</div>}
        <div className="absolute bottom-1.5 left-1.5 flex max-w-[60%] items-center gap-1 rounded-full bg-white/95 py-0.5 pl-0.5 pr-2 shadow">
          {brand.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.logoUrl} alt="" className="h-5 w-5 shrink-0 rounded-full bg-white object-contain" />
          ) : (
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[10px] font-bold text-brand-contrast">{brand.displayName[0]}</span>
          )}
          <span className="truncate text-[10px] font-semibold">{brand.displayName}</span>
        </div>
      </div>
    </div>
  );
}
