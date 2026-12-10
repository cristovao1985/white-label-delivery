import { ImageResponse } from 'next/og';
import QRCode from 'qrcode';
import { ART_SIZE, type ArtRequest } from '@/lib/art';
import { clip, inlineImage, isLoggedIn, loadFonts } from './shared';
import { renderArt } from './templates';

/**
 * POST /api/arte → PNG da arte para redes sociais (feed 1080×1080 ou stories 1080×1920).
 * Só para lojista logado: o token do painel é conferido na API.
 * (roda no Node, o padrão do Next: lê as fontes do disco)
 */

export async function POST(req: Request) {
  if (!(await isLoggedIn(req))) return new Response('Não autorizado', { status: 401 });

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
