import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Partes comuns das rotas que desenham imagens (/api/arte e /api/arte/qr). */

const API = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// fontes Inter (licença OFL) em public/fonts; o servidor standalone roda a partir da pasta do app
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 700 | 900; style: 'normal' }[]> | null = null;
export function loadFonts() {
  fonts ??= Promise.all(
    ([400, 700, 900] as const).map(async (weight) => ({
      name: 'Inter',
      data: await readFile(join(process.cwd(), 'public', 'fonts', `inter-latin-${weight}-normal.woff`)),
      weight,
      style: 'normal' as const,
    })),
  );
  return fonts;
}

/** Busca a foto e devolve em base64 (assim uma foto que não carrega não derruba a arte). */
export async function inlineImage(url?: string | null) {
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;
  if (!/^https:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const type = res.headers.get('content-type') ?? '';
    if (!res.ok || !/^image\/(png|jpe?g|webp|gif)/.test(type)) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 4_000_000) return null;
    return `data:${type.split(';')[0]};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.slice(0, n) : '');

/** Só lojista logado: confere o token do painel na API. */
export async function isLoggedIn(req: Request) {
  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return false;
  const me = await fetch(`${API}/auth/me`, { headers: { authorization: auth } }).catch(() => null);
  return !!me?.ok;
}
