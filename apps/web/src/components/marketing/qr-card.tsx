'use client';

import { useEffect, useState } from 'react';
import { Download, Printer, QrCode } from 'lucide-react';
import { Alert, Button, Checkbox, Field, Input, Select } from '@/components/ui';
import { auth, type Branding, type StoreSummary } from '@/lib/api';
import { shortCatalogUrl } from '@/lib/catalog-link';
import { withSource } from '@/lib/order-source';
import { QR_CARD, qrPrintHtml, type QrCardRequest, type QrCardStyle } from '@/lib/qr-card';

/** Plaquinha 10 × 15 cm com o QR Code do cardápio, para balcão, mesa, vitrine ou embalagem. */
export function QrCardSection({ branding, stores }: { branding: Branding; stores: StoreSummary[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rounded-2xl bg-white p-4 ring-1 ring-zinc-200">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 text-left">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast">
          <QrCode aria-hidden className="h-5 w-5" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">QR Code para imprimir (10 × 15 cm)</span>
          <span className="block text-sm text-zinc-500">Placa com a sua marca para o balcão, a mesa ou a embalagem: o cliente aponta a câmera e faz o pedido.</span>
        </span>
        <span className="shrink-0 text-sm font-medium text-brand">{open ? 'Fechar' : 'Criar placa'}</span>
      </button>
      {open && <Editor branding={branding} stores={stores} />}
    </section>
  );
}

function Editor({ branding, stores }: { branding: Branding; stores: StoreSummary[] }) {
  const [storeId, setStoreId] = useState(stores[0]?.id ?? '');
  const [title, setTitle] = useState('Faça seu pedido aqui');
  const [subtitle, setSubtitle] = useState('Aponte a câmera do celular para o QR Code');
  const [style, setStyle] = useState<QrCardStyle>('cor');
  const [showLink, setShowLink] = useState(true);
  const [preview, setPreview] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const store = stores.find((s) => s.id === storeId);
  const link = branding.slug && store ? shortCatalogUrl(branding, store.slug, stores.length) : '';
  const request: QrCardRequest | null = link
    ? {
        brand: { name: branding.displayName, primary: branding.primaryColor, logoUrl: branding.logoUrl },
        ...(stores.length > 1 ? { storeName: store!.name } : {}),
        title,
        subtitle,
        // o pedido feito por ele chega como "Catálogo · Panfleto / QR"
        link: withSource(link, 'panfleto'),
        ...(showLink ? { shownLink: link } : {}),
        style,
      }
    : null;
  const requestKey = request ? JSON.stringify(request) : '';

  useEffect(() => {
    if (!requestKey) return;
    let alive = true;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/arte/qr', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
          body: requestKey,
        });
        if (!res.ok) throw new Error(res.status === 401 ? 'Sessão expirada. Entre de novo.' : 'Não foi possível gerar a placa');
        const url = URL.createObjectURL(await res.blob());
        if (!alive) return URL.revokeObjectURL(url);
        setPreview(url);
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

  useEffect(() => () => URL.revokeObjectURL(preview), [preview]);

  function download() {
    const slug = `${branding.displayName}${stores.length > 1 ? ` ${store?.name}` : ''}`
      .normalize('NFD')
      .replace(/[^\x00-\x7f]/g, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .toLowerCase();
    const a = document.createElement('a');
    a.href = preview;
    a.download = `qrcode-10x15-${slug}.png`;
    a.click();
  }

  function print(layout: '10x15' | 'a4') {
    const w = window.open('', '_blank');
    if (!w) return setError('O navegador bloqueou a janela de impressão. Libere os pop-ups deste site e tente de novo.');
    w.document.write(qrPrintHtml(preview, layout));
    w.document.close();
  }

  return (
    <div className="mt-4 grid grid-cols-1 gap-5 border-t border-zinc-100 pt-4 sm:grid-cols-[minmax(0,1fr)_240px]">
      <div className="flex flex-col gap-4">
        {error && <Alert>{error}</Alert>}
        {stores.length > 1 && (
          <Field label="Loja">
            <Select value={storeId} onChange={(e) => setStoreId(e.target.value)}>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Chamada">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={45} />
        </Field>
        <Field label="Texto de apoio">
          <Input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} maxLength={80} />
        </Field>
        <Field label="Fundo">
          <Select value={style} onChange={(e) => setStyle(e.target.value as QrCardStyle)}>
            <option value="cor">Cor da loja</option>
            <option value="claro">Branco (gasta menos tinta)</option>
          </Select>
        </Field>
        <Checkbox label="Mostrar o endereço do cardápio" checked={showLink} onChange={(e) => setShowLink(e.target.checked)} />

        <div className="flex flex-wrap gap-2">
          <Button onClick={() => print('a4')} disabled={!preview || loading}>
            <Printer aria-hidden className="h-4 w-4" />
            Imprimir 3 em A4
          </Button>
          <Button variant="ghost" onClick={() => print('10x15')} disabled={!preview || loading}>
            <Printer aria-hidden className="h-4 w-4" />
            Imprimir 1 (papel 10 × 15)
          </Button>
          <Button variant="ghost" onClick={download} disabled={!preview || loading}>
            <Download aria-hidden className="h-4 w-4" />
            Baixar imagem
          </Button>
        </div>
        <p className="text-xs text-zinc-500">
          Imprima em tamanho real (escala 100%). A imagem baixada já sai com 10 × 15 cm em 300 dpi, pronta para a gráfica. Teste o QR Code com o celular antes de imprimir várias.
        </p>
      </div>

      <div className="relative mx-auto w-full max-w-60 self-start overflow-hidden rounded-xl bg-zinc-100 ring-1 ring-zinc-200" style={{ aspectRatio: `${QR_CARD.width} / ${QR_CARD.height}` }}>
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Prévia da placa com o QR Code" className="h-full w-full object-contain" />
        )}
        {loading && <span className="absolute right-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">Atualizando…</span>}
      </div>
    </div>
  );
}
