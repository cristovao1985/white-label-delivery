/* eslint-disable @next/next/no-img-element -- imagens desenhadas pelo gerador (satori), não pelo navegador */
import type { CSSProperties } from 'react';
import { ImageResponse } from 'next/og';
import QRCode from 'qrcode';
import { QR_CARD, type QrCardRequest } from '@/lib/qr-card';
import { clip, inlineImage, isLoggedIn, loadFonts } from '../shared';
import { onColor } from '../templates';

/** POST /api/arte/qr → PNG da plaquinha com o QR Code do cardápio: 10 × 15 cm a 300 dpi. Só para lojista logado. */

const flex = (s: CSSProperties = {}): CSSProperties => ({ display: 'flex', ...s });

function crc32(buf: Buffer) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

/** Grava a resolução no PNG (bloco pHYs): a gráfica e o Word abrem a imagem já com 10 × 15 cm. */
function withDpi(png: Buffer, dpi: number) {
  // o gerador já grava 72 dpi: tira esse bloco antes de pôr o nosso
  const old = png.indexOf('pHYs', 33, 'latin1');
  if (old > 0 && old < png.indexOf('IDAT', 33, 'latin1')) png = Buffer.concat([png.subarray(0, old - 4), png.subarray(old + 17)]);
  const perMeter = Math.round(dpi / 0.0254);
  const body = Buffer.alloc(13);
  body.write('pHYs', 0, 'latin1');
  body.writeUInt32BE(perMeter, 4);
  body.writeUInt32BE(perMeter, 8);
  body[12] = 1;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(9);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  // logo depois do cabeçalho (assinatura de 8 bytes + IHDR de 25)
  return Buffer.concat([png.subarray(0, 33), len, body, crc, png.subarray(33)]);
}

export async function POST(req: Request) {
  if (!(await isLoggedIn(req))) return new Response('Não autorizado', { status: 401 });
  let b: QrCardRequest;
  try {
    b = await req.json();
  } catch {
    return new Response('Corpo inválido', { status: 400 });
  }
  const link = clip(b.link, 300);
  if (!/^https?:\/\//i.test(link)) return new Response('Link inválido', { status: 400 });
  const name = clip(b.brand?.name, 60) || 'Minha loja';
  const storeName = clip(b.storeName, 60);
  const title = clip(b.title, 60) || 'Faça seu pedido aqui';
  const subtitle = clip(b.subtitle, 110);
  const shown = clip(b.shownLink, 80).replace(/^https?:\/\//, '');
  const primary = /^#[0-9a-f]{6}$/i.test(b.brand?.primary ?? '') ? b.brand.primary : '#18181b';
  const colored = b.style !== 'claro';
  const bg = colored ? primary : '#ffffff';
  const ink = colored ? onColor(primary) : '#18181b';
  // selo da inicial: sempre contrasta com o fundo
  const badgeBg = colored ? '#ffffff' : primary;
  const badgeInk = colored ? '#18181b' : onColor(primary);

  const [fonts, logo, qr] = await Promise.all([
    loadFonts(),
    inlineImage(b.brand?.logoUrl),
    QRCode.toDataURL(link, { margin: 2, width: 1200, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }),
  ]);

  const image = new ImageResponse(
    (
      <div style={flex({ width: '100%', height: '100%', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', background: bg, color: ink, padding: '84px 80px 76px', fontFamily: 'Inter' })}>
        <div style={flex({ flexDirection: 'column', alignItems: 'center', gap: 22 })}>
          {logo ? (
            <img src={logo} width={190} height={190} style={{ borderRadius: 40, objectFit: 'cover', background: '#ffffff' }} alt="" />
          ) : (
            <div style={flex({ width: 190, height: 190, borderRadius: 40, background: badgeBg, color: badgeInk, alignItems: 'center', justifyContent: 'center', fontSize: 104, fontWeight: 900 })}>{name.charAt(0).toUpperCase()}</div>
          )}
          <div style={flex({ flexDirection: 'column', alignItems: 'center' })}>
            <div style={flex({ fontSize: name.length > 26 ? 44 : 54, fontWeight: 700, textAlign: 'center' })}>{name}</div>
            {storeName && <div style={flex({ fontSize: 34, textAlign: 'center' })}>{storeName}</div>}
          </div>
        </div>

        <div style={flex({ fontSize: title.length > 32 ? 70 : title.length > 22 ? 84 : 98, fontWeight: 900, textAlign: 'center', lineHeight: 1.08, textWrap: 'balance', maxWidth: 1020 })}>{title}</div>

        <div style={flex({ background: '#ffffff', padding: 14, borderRadius: 44, border: colored ? '0' : `10px solid ${primary}` })}>
          <img src={qr} width={colored ? 760 : 740} height={colored ? 760 : 740} alt="" style={{ borderRadius: 30 }} />
        </div>

        <div style={flex({ flexDirection: 'column', alignItems: 'center', gap: 14 })}>
          {subtitle && <div style={flex({ fontSize: 42, fontWeight: 700, textAlign: 'center', lineHeight: 1.25, maxWidth: 980 })}>{subtitle}</div>}
          {shown && <div style={flex({ fontSize: 30, textAlign: 'center' })}>A câmera não leu? Digite na internet:</div>}
          {shown && <div style={flex({ fontSize: shown.length > 42 ? 32 : 42, fontWeight: 700, textAlign: 'center' })}>{shown}</div>}
        </div>
      </div>
    ),
    { width: QR_CARD.width, height: QR_CARD.height, fonts },
  );
  const png = withDpi(Buffer.from(await image.arrayBuffer()), QR_CARD.dpi);
  return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
}
