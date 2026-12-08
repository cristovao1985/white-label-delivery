import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * POST /api/foto {url} → a imagem de um link externo (https), para o painel copiar as fotos
 * importadas de outra plataforma para dentro do sistema (o navegador não consegue baixar direto
 * de outro site por causa do CORS). Só para lojista logado.
 *
 * Segurança: só https, só endereços públicos (nada de localhost ou rede interna, inclusive depois
 * de redirecionar), só PNG/JPG/WebP/GIF e até 8 MB.
 */

const API = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const MAX_BYTES = 8_000_000;

/** IPv4/IPv6 de rede interna, loopback, link-local etc. */
function isPrivate(ip: string) {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivate(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb');
}

async function isPublicHttps(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) return false;
  try {
    const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    return addrs.length > 0 && addrs.every((a) => !isPrivate(a.address));
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return new Response('Não autorizado', { status: 401 });
  const me = await fetch(`${API}/auth/me`, { headers: { authorization: auth } }).catch(() => null);
  if (!me?.ok) return new Response('Não autorizado', { status: 401 });

  const body = (await req.json().catch(() => null)) as { url?: unknown } | null;
  let url = typeof body?.url === 'string' ? body.url.trim() : '';
  if (/^http:\/\//i.test(url)) url = `https://${url.slice(7)}`; // muitas plataformas servem as fotos nos dois
  try {
    // segue até 3 redirecionamentos, conferindo o endereço a cada passo
    for (let hop = 0; hop < 4; hop++) {
      if (!(await isPublicHttps(url))) return new Response('Link de foto não permitido', { status: 400 });
      const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { accept: 'image/*' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location')!, url).href;
        continue;
      }
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!res.ok || !/^image\/(png|jpe?g|webp|gif)$/.test(type)) return new Response('Não é uma foto', { status: 422 });
      if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return new Response('Foto grande demais', { status: 413 });
      const buf = await res.arrayBuffer();
      if (buf.byteLength > MAX_BYTES) return new Response('Foto grande demais', { status: 413 });
      return new Response(buf, { headers: { 'content-type': type, 'cache-control': 'no-store' } });
    }
    return new Response('Redirecionamentos demais', { status: 422 });
  } catch {
    return new Response('Não foi possível baixar a foto', { status: 502 });
  }
}
