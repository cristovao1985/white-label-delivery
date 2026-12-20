import QRCode from 'qrcode';

const SLUG = /^[a-z0-9-]{1,80}$/i;

/** GET /tv/qr?t=cliente&s=loja&c=000000 → PNG transparente com o QR Code do cardápio da loja. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const t = q.get('t') ?? '';
  const s = q.get('s') ?? '';
  if (!SLUG.test(t) || !SLUG.test(s)) return new Response('Loja inválida', { status: 400 });
  // atrás do proxy, o endereço que a TV abriu vem nos cabeçalhos
  const host = req.headers.get('host') ?? '';
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0] ?? (/^(localhost|127\.|192\.168\.|10\.)/.test(host) ? 'http' : 'https');
  const png = await QRCode.toBuffer(`${proto}://${host}/c/${t}/${s}`, { margin: 0, width: 480, color: { dark: q.get('c') === 'ffffff' ? '#ffffff' : '#000000', light: '#00000000' } });
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' } });
}
