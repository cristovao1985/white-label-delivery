import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import QRCode from 'qrcode';
import { ART_SIZE, type ArtRequest } from '@/lib/art';
import { renderArt } from './templates';

/**
 * POST /api/arte → PNG da arte para redes sociais (feed 1080×1080 ou stories 1080×1920).
 * Só para lojista logado: o token do painel é conferido na API.
 * (roda no Node, o padrão do Next: lê as fontes do disco)
 */

const API = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

// fontes Inter (licença OFL) em public/fonts; o servidor standalone roda a partir da pasta do app
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 700 | 900; style: 'normal' }[]> | null = null;
function loadFonts() {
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
async function inlineImage(url?: string | null) {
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

const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.slice(0, n) : '');

export async function POST(req: Request) {
  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return new Response('Não autorizado', { status: 401 });
  const me = await fetch(`${API}/auth/me`, { headers: { authorization: auth } }).catch(() => null);
  if (!me?.ok) return new Response('Não autorizado', { status: 401 });

  let body: ArtRequest;
  try {
    body = await req.json();
  } catch {
    return new Response('Corpo inválido', { status: 400 });
  }
  const size = ART_SIZE[body.format] ?? ART_SIZE.feed;
  const r: ArtRequest = {
    template: ['produto', 'promocao', 'cupom', 'frete'].includes(body.template) ? body.template : 'produto',
    format: body.format === 'story' ? 'story' : 'feed',
    brand: {
      name: clip(body.brand?.name, 60) || 'Minha loja',
      primary: clip(body.brand?.primary, 7),
      secondary: clip(body.brand?.secondary, 7),
      logoUrl: null,
    },
    title: clip(body.title, 90),
    subtitle: clip(body.subtitle, 160),
    cta: clip(body.cta, 50) || 'Peça pelo link',
    priceCents: typeof body.priceCents === 'number' ? body.priceCents : null,
    oldPriceCents: typeof body.oldPriceCents === 'number' ? body.oldPriceCents : null,
    code: clip(body.code, 30),
    validity: clip(body.validity, 60),
    link: clip(body.link, 200),
    showQr: body.showQr !== false,
  };

  const [fontData, image, logo, qr] = await Promise.all([
    loadFonts(),
    inlineImage(body.imageUrl),
    inlineImage(body.brand?.logoUrl),
    r.showQr && r.link ? QRCode.toDataURL(r.link, { margin: 1, width: 400, errorCorrectionLevel: 'M' }) : Promise.resolve(null),
  ]);
  r.brand.logoUrl = logo;

  return new ImageResponse(renderArt(r, size, qr, image), {
    width: size.width,
    height: size.height,
    fonts: fontData,
    headers: { 'Cache-Control': 'no-store' },
  });
}
