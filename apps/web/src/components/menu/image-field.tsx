'use client';

import { useRef, useState } from 'react';
import { Button, Input } from '@/components/ui';

/** Tamanho máximo do lado maior da foto salva (px). Suficiente para o catálogo e leve no celular. */
const MAX_SIDE = 800;

/**
 * Lê uma imagem do computador/celular, reduz para no máximo 800 px e devolve em base64 (JPEG).
 * Assim uma foto de 5 MB da câmera vira ~80 KB e o cardápio continua rápido.
 */
export async function fileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error('Escolha uma imagem PNG, JPG, WebP ou GIF');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Não foi possível ler a imagem');
  ctx.fillStyle = '#fff'; // PNG transparente: fundo branco no JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

const isData = (v: string) => v.startsWith('data:');

/** Foto: enviar do computador (vira base64) ou colar um link https://. */
export function ImageField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function pick(file?: File) {
    if (!file) return;
    setError('');
    setBusy(true);
    try {
      onChange(await fileToDataUrl(file));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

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
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" className="py-1 text-xs" onClick={() => input.current?.click()} disabled={busy}>
          {busy ? 'Lendo foto…' : value ? 'Trocar foto' : 'Enviar foto do computador'}
        </Button>
        {value && (
          <Button type="button" variant="ghost" className="py-1 text-xs" onClick={() => onChange('')}>
            Remover foto
          </Button>
        )}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      <Input
        value={isData(value) ? '' : value}
        onChange={(e) => onChange(e.target.value.trim())}
        placeholder={isData(value) ? `Foto enviada do computador (${Math.round((value.length * 3) / 4 / 1024)} KB)` : 'ou cole o link: https://…'}
        aria-label="Link da foto"
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
