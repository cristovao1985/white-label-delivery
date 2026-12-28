import { SERVER_API_URL } from '@/lib/catalog';

/** maior lado que cada foto ocupa nas telas (celular, totem e TV) */
const SIZE: Record<string, number> = { logo: 320, categoria: 640, produto: 800, capa: 1280 };

type Photo = { body: Uint8Array<ArrayBuffer>; type: string };
/** fotos já reduzidas; o navegador guarda a dele, isto poupa trabalho entre um cliente e outro */
const ready = new Map<string, Photo>();
const MAX_BYTES = 48 * 1024 * 1024;
let bytes = 0;

function keep(key: string, p: Photo) {
  if (ready.has(key)) return;
  ready.set(key, p);
  bytes += p.body.byteLength;
  for (const [k, old] of ready) {
    if (bytes <= MAX_BYTES) break;
    ready.delete(k);
    bytes -= old.body.byteLength;
  }
}

async function shrink(original: Photo, size: number): Promise<Photo> {
  // GIF pode ser animado: vai como está
  if (original.type === 'image/gif') return original;
  try {
    const { default: sharp } = await import('sharp');
    const out = await sharp(original.body).rotate().resize({ width: size, height: size, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    return out.byteLength < original.body.byteLength ? { body: new Uint8Array(out), type: 'image/webp' } : original;
  } catch (e) {
    console.warn('Foto sem redução:', e);
    return original;
  }
}

const reply = (p: Photo, cache: string) =>
  new Response(p.body, { headers: { 'Content-Type': p.type, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' } });

/** GET /fotos/{produto|categoria|logo|capa}/{id ou cliente}/{versão}.webp: foto do cardápio, reduzida e guardada pelo navegador. */
export async function GET(_req: Request, { params }: { params: Promise<{ kind: string; key: string; file: string }> }) {
  const { kind, key, file } = await params;
  const version = /^([0-9a-f]{12})\.webp$/.exec(file)?.[1];
  if (!version || !Object.hasOwn(SIZE, kind) || !/^[a-z0-9-]{1,80}$/i.test(key)) return new Response(null, { status: 404 });
  const forever = 'public, max-age=31536000, immutable';
  const id = `${kind}/${key}/${version}`;
  const hit = ready.get(id);
  if (hit) return reply(hit, forever);

  const res = await fetch(`${SERVER_API_URL}/public/photos/${id}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok) return new Response(null, { status: res?.status === 404 ? 404 : 502, headers: { 'Cache-Control': 'no-store' } });
  const photo = await shrink({ body: new Uint8Array(await res.arrayBuffer()), type: res.headers.get('content-type') ?? 'image/jpeg' }, SIZE[kind]);
  // a loja trocou a foto depois de a página abrir: mostra a nova, sem guardar no endereço da antiga
  if (res.headers.get('cache-control')?.includes('no-store')) return reply(photo, 'no-store');
  keep(id, photo);
  return reply(photo, forever);
}
