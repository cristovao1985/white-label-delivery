'use client';

import { useRef, useState } from 'react';
import { Button, Input } from '@/components/ui';

/** Ainda cabe no limite da API (~1 MB de imagem). */
const MAX_DATA_URL = 1_300_000;

export type ImageKind = 'photo' | 'logo' | 'cover' | 'tv';

/**
 * Como cada tipo de imagem é salvo:
 * - photo: produto, até 800 px, JPEG (foto de 5 MB vira ~80 KB);
 * - logo: até 512 px, PNG (mantém o fundo transparente);
 * - cover: capa do catálogo, até 1600 px de largura, JPEG.
 * - tv: arte da Oxe TV, até 1920 px, JPEG.
 */
const KIND: Record<ImageKind, { maxSide: number; type: 'image/jpeg' | 'image/png'; label: string }> = {
  photo: { maxSide: 800, type: 'image/jpeg', label: 'foto' },
  logo: { maxSide: 512, type: 'image/png', label: 'logo' },
  cover: { maxSide: 1600, type: 'image/jpeg', label: 'capa' },
  tv: { maxSide: 1920, type: 'image/jpeg', label: 'arte' },
};

function render(bitmap: ImageBitmap, maxSide: number, type: 'image/jpeg' | 'image/png') {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Não foi possível ler a imagem');
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#fff'; // PNG transparente: fundo branco no JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(type, 0.82);
}

/** Lê uma imagem do computador/celular, reduz e devolve em base64. */
export async function fileToDataUrl(file: File, kind: ImageKind = 'photo'): Promise<string> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error('Escolha uma imagem PNG, JPG, WebP ou GIF');
  const { maxSide, type } = KIND[kind];
  const bitmap = await createImageBitmap(file);
  try {
    let url = render(bitmap, maxSide, type);
    // logo PNG muito detalhado pode passar do limite: reduz um pouco e, em último caso, vira JPEG
    if (url.length > MAX_DATA_URL) url = render(bitmap, Math.round(maxSide * 0.7), type);
    if (url.length > MAX_DATA_URL) url = render(bitmap, maxSide, 'image/jpeg');
    if (url.length > MAX_DATA_URL) throw new Error('Imagem grande demais. Tente outra.');
    return url;
  } finally {
    bitmap.close();
  }
}

const isData = (v: string) => v.startsWith('data:');

/**
 * Imagem: enviar do computador/celular (vira base64), colar uma imagem copiada ou um link https://.
 * Mostra uma miniatura pequena ao lado dos botões (no celular não ocupa a tela).
 */
export function ImageField({
  value,
  onChange,
  kind = 'photo',
  showPreview = true,
}: {
  value: string;
  onChange: (v: string) => void;
  kind?: ImageKind;
  showPreview?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const label = KIND[kind].label;

  async function pick(file?: File) {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      onChange(await fileToDataUrl(file, kind));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  const thumb = kind === 'cover' ? 'h-16 w-32' : 'h-16 w-16';

  return (
    <div
      className="flex flex-col gap-2"
      onPaste={(e) => {
        // colar uma imagem copiada (Ctrl+V) também funciona
        const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
        if (file) {
          e.preventDefault();
          pick(file);
        }
      }}
    >
      <div className="flex items-center gap-3">
        {showPreview && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className={`${thumb} flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-zinc-300 bg-zinc-50 text-[11px] text-zinc-400`}
            aria-label={value ? `Trocar ${label}` : `Enviar ${label}`}
          >
            {value ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={value} alt="" className={`h-full w-full ${kind === 'logo' ? 'object-contain' : 'object-cover'}`} />
            ) : (
              `sem ${label}`
            )}
          </button>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="ghost" className="py-1.5 text-xs" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? 'Lendo imagem…' : value ? `Trocar ${label}` : `Enviar ${label}`}
          </Button>
          {value && (
            <Button type="button" variant="ghost" className="py-1.5 text-xs" onClick={() => onChange('')}>
              Remover
            </Button>
          )}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      <Input
        value={isData(value) ? '' : value}
        onChange={(e) => onChange(e.target.value.trim())}
        placeholder={isData(value) ? `Imagem enviada (${Math.round((value.length * 3) / 4 / 1024)} KB)` : 'ou cole o link: https://…'}
        aria-label={`Link da ${label}`}
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
