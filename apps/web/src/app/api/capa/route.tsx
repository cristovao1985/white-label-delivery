/* eslint-disable @next/next/no-img-element -- imagens desenhadas pelo gerador (satori), não pelo navegador */
import type { CSSProperties, ReactNode } from 'react';
import { ImageResponse } from 'next/og';
import { COVER_LIMITS, COVER_SIZE, type CoverRequest, type CoverTemplate } from '@/lib/cover';
import { loadOgFonts } from '@/lib/og-fonts';
import { onColor } from '../arte/templates';

/**
 * POST /api/capa → imagem da capa do catálogo (1600×800), montada no editor "Criar capa".
 * Só para lojista logado: o token do painel é conferido na API.
 *
 * Cuidados do desenho: no catálogo a logo e o nome ficam no canto de baixo à esquerda,
 * então o texto vai à direita; no computador aparece só a faixa do meio (3:1), então nada
 * importante perto das bordas de cima e de baixo.
 */

const API = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const { width: W, height: H } = COVER_SIZE;

/** Foto em base64 (uma foto que não carrega não derruba a capa). */
async function inlineImage(url: unknown) {
  if (typeof url !== 'string' || !url) return null;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/.test(url)) return url.length < 4_000_000 ? url : null;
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

/** corta no limite; "R$ 50" não quebra no meio */
const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.trim().slice(0, n).replace(/R\$ /g, 'R$ ') : '');
const color = (s: unknown, fallback: string) => (typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s) ? s : fallback);
const flex = (s: CSSProperties = {}): CSSProperties => ({ display: 'flex', ...s });

interface Ctx {
  title: string;
  subtitle: string;
  primary: string;
  secondary: string;
  images: string[];
}

/** Título e frase, alinhados à direita; o tamanho do título diminui quando o texto é longo. */
function Text({ c, fg, accent, width }: { c: Ctx; fg: string; accent: string; width: number }) {
  const big = c.title.length <= 22 ? 92 : c.title.length <= 34 ? 76 : 62;
  return (
    <div style={flex({ flexDirection: 'column', alignItems: 'flex-end', gap: 22, width, textAlign: 'right' })}>
      <div style={flex({ width: 96, height: 10, borderRadius: 10, background: accent })} />
      {c.title && <div style={flex({ fontSize: big, fontWeight: 900, lineHeight: 1.05, color: fg, justifyContent: 'flex-end' })}>{c.title}</div>}
      {c.subtitle && <div style={flex({ fontSize: 48, fontWeight: 700, lineHeight: 1.25, color: fg, opacity: 0.88, justifyContent: 'flex-end' })}>{c.subtitle}</div>}
    </div>
  );
}

function Img({ src, w, h }: { src: string; w: number; h: number }) {
  return <img src={src} width={w} height={h} style={{ width: w, height: h, objectFit: 'cover' }} alt="" />;
}

/** Fotos do cardápio: colagem à esquerda e uma faixa inclinada na cor da marca com o texto. */
function Photos({ c }: { c: Ctx }) {
  const fg = onColor(c.primary);
  const area = 1020; // largura da colagem (a faixa cobre a ponta)
  const [a, b, d] = c.images;
  return (
    <div style={flex({ width: W, height: H, position: 'relative', background: c.secondary, fontFamily: 'Inter' })}>
      <div style={flex({ position: 'absolute', left: 0, top: 0, width: area, height: H })}>
        {c.images.length >= 3 ? (
          <>
            <Img src={a} w={620} h={H} />
            <div style={flex({ flexDirection: 'column' })}>
              <Img src={b} w={area - 620} h={H / 2} />
              <Img src={d} w={area - 620} h={H / 2} />
            </div>
          </>
        ) : c.images.length === 2 ? (
          <>
            <Img src={a} w={area / 2} h={H} />
            <Img src={b} w={area / 2} h={H} />
          </>
        ) : a ? (
          <Img src={a} w={area} h={H} />
        ) : (
          <Circles c={c} />
        )}
      </div>
      {/* faixa inclinada: um retângulo grande girado, saindo pelas bordas */}
      <div style={flex({ position: 'absolute', left: 860, top: -300, width: 1200, height: H + 600, background: c.primary, transform: 'rotate(10deg)' })} />
      <div style={flex({ position: 'absolute', left: 860, top: -300, width: 26, height: H + 600, background: c.secondary, transform: 'rotate(10deg)' })} />
      <div style={flex({ position: 'absolute', right: 60, top: 0, height: H, alignItems: 'center' })}>
        <Text c={c} fg={fg} accent={c.secondary} width={600} />
      </div>
    </div>
  );
}

/** Círculos decorativos (fundo sem foto). */
function Circles({ c }: { c: Ctx }) {
  const ring = onColor(c.primary) === '#ffffff' ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.10)';
  return (
    <div style={flex({ position: 'absolute', left: 0, top: 0, width: W, height: H, background: c.primary })}>
      <div style={flex({ position: 'absolute', left: -220, top: -180, width: 760, height: 760, borderRadius: 760, background: c.secondary, opacity: 0.9 })} />
      <div style={flex({ position: 'absolute', left: 380, top: 430, width: 420, height: 420, borderRadius: 420, border: `40px solid ${ring}` })} />
      <div style={flex({ position: 'absolute', left: 520, top: 90, width: 120, height: 120, borderRadius: 120, background: ring })} />
      <div style={flex({ position: 'absolute', left: 120, top: 560, width: 70, height: 70, borderRadius: 70, background: ring })} />
    </div>
  );
}

/** Cor da marca: fundo na cor principal, círculos à esquerda e o texto grande à direita. */
function Brand({ c }: { c: Ctx }) {
  return (
    <div style={flex({ width: W, height: H, position: 'relative', fontFamily: 'Inter' })}>
      <Circles c={c} />
      <div style={flex({ position: 'absolute', right: 90, top: 0, height: H, alignItems: 'center' })}>
        <Text c={c} fg={onColor(c.primary)} accent={c.secondary} width={820} />
      </div>
    </div>
  );
}

/** Foto em destaque: a foto ocupa a capa e escurece à direita, onde fica o texto. */
function Feature({ c }: { c: Ctx }) {
  const [a] = c.images;
  return (
    <div style={flex({ width: W, height: H, position: 'relative', background: c.primary, fontFamily: 'Inter' })}>
      {a ? <div style={flex({ position: 'absolute', left: 0, top: 0 })}><Img src={a} w={W} h={H} /></div> : <Circles c={c} />}
      <div
        style={flex({
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          backgroundImage: 'linear-gradient(90deg, rgba(0,0,0,0) 25%, rgba(0,0,0,0.55) 55%, rgba(0,0,0,0.82) 100%)',
        })}
      />
      <div style={flex({ position: 'absolute', right: 80, top: 0, height: H, alignItems: 'center' })}>
        <Text c={c} fg="#ffffff" accent={c.primary} width={720} />
      </div>
    </div>
  );
}

const RENDER: Record<CoverTemplate, (p: { c: Ctx }) => ReactNode> = { fotos: Photos, cor: Brand, destaque: Feature };

export async function POST(req: Request) {
  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return new Response('Não autorizado', { status: 401 });
  const me = await fetch(`${API}/auth/me`, { headers: { authorization: auth } }).catch(() => null);
  if (!me?.ok) return new Response('Não autorizado', { status: 401 });

  let body: Partial<CoverRequest>;
  try {
    body = await req.json();
  } catch {
    return new Response('Corpo inválido', { status: 400 });
  }
  const template: CoverTemplate = body.template === 'cor' || body.template === 'destaque' ? body.template : 'fotos';
  const max = template === 'fotos' ? 3 : template === 'destaque' ? 1 : 0;
  const images = (await Promise.all((Array.isArray(body.images) ? body.images : []).slice(0, max).map(inlineImage))).filter((x): x is string => !!x);
  const c: Ctx = {
    title: clip(body.title, COVER_LIMITS.title),
    subtitle: clip(body.subtitle, COVER_LIMITS.subtitle),
    primary: color(body.primary, '#E11D48'),
    secondary: color(body.secondary, '#111827'),
    images,
  };
  const Art = RENDER[template];
  return new ImageResponse(<Art c={c} />, { width: W, height: H, fonts: await loadOgFonts(), headers: { 'Cache-Control': 'no-store' } });
}
