/* eslint-disable @next/next/no-img-element -- imagens desenhadas pelo gerador (satori), não pelo navegador */
import type { CSSProperties, ReactNode } from 'react';
import { brl, type ArtRequest } from '@/lib/art';

/** Texto escuro ou claro sobre a cor (contraste). */
export function onColor(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111111' : '#ffffff';
}

/** "R$ 30" não quebra no meio */
const nb = (t?: string) => (t ?? '').replace(/R$ /g, 'R$ ');

const safe = (hex: string, fallback: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback);

interface Ctx {
  r: ArtRequest;
  story: boolean;
  W: number;
  H: number;
  primary: string;
  secondary: string;
  qr: string | null;
  image: string | null;
}

const flex = (s: CSSProperties = {}): CSSProperties => ({ display: 'flex', ...s });

function Header({ c, color, onPrimary = false }: { c: Ctx; color: string; onPrimary?: boolean }) {
  // em fundo da cor principal, o selo vira branco com a letra na cor (senão some)
  const badgeBg = onPrimary ? '#ffffff' : c.primary;
  const badgeFg = onPrimary ? c.primary : onColor(c.primary);
  const { r } = c;
  return (
    <div style={flex({ alignItems: 'center', gap: 24 })}>
      {r.brand.logoUrl ? (
        <img src={r.brand.logoUrl} width={96} height={96} style={{ borderRadius: 24, objectFit: 'cover', background: '#ffffff' }} alt="" />
      ) : (
        <div style={flex({ width: 96, height: 96, borderRadius: 24, background: badgeBg, color: badgeFg, alignItems: 'center', justifyContent: 'center', fontSize: 52, fontWeight: 900 })}>
          {r.brand.name.charAt(0).toUpperCase()}
        </div>
      )}
      <div style={flex({ fontSize: 40, fontWeight: 700, color, maxWidth: 820 })}>{r.brand.name}</div>
    </div>
  );
}

function Footer({ c, color }: { c: Ctx; color: string }) {
  const { r } = c;
  return (
    <div style={flex({ alignItems: 'center', justifyContent: 'space-between', gap: 32 })}>
      <div style={flex({ flexDirection: 'column', gap: 8, flex: 1 })}>
        <div style={flex({ fontSize: c.story ? 44 : 34, fontWeight: 900, color })}>{r.cta}</div>
        <div style={flex({ fontSize: 26, color, opacity: 0.75 })}>{r.link.replace(/^https?:\/\//, '')}</div>
      </div>
      {c.qr && (
        <div style={flex({ background: '#ffffff', padding: 14, borderRadius: 24 })}>
          <img src={c.qr} width={c.story ? 220 : 140} height={c.story ? 220 : 140} alt="" />
        </div>
      )}
    </div>
  );
}

function Photo({ c, height }: { c: Ctx; height: number }) {
  return c.image ? (
    <img src={c.image} width={c.W - 112} height={height} style={{ borderRadius: 40, objectFit: 'cover' }} alt="" />
  ) : (
    <div style={flex({ width: c.W - 112, height, borderRadius: 40, background: c.primary, alignItems: 'center', justifyContent: 'center', color: onColor(c.primary), fontSize: 120, fontWeight: 900 })}>
      {c.r.title.charAt(0).toUpperCase()}
    </div>
  );
}

function Frame({ c, bg, children }: { c: Ctx; bg: string; children: ReactNode }) {
  return <div style={flex({ width: c.W, height: c.H, background: bg, padding: 56, gap: 28, flexDirection: 'column', justifyContent: 'space-between', fontFamily: 'Inter' })}>{children}</div>;
}

/** Produto em destaque e Promoção: foto grande + nome + preço. */
function ProductArt({ c, promo }: { c: Ctx; promo: boolean }) {
  const { r } = c;
  const text = onColor(c.secondary);
  const pct = promo && r.oldPriceCents && r.priceCents && r.oldPriceCents > r.priceCents ? Math.round((1 - r.priceCents / r.oldPriceCents) * 100) : null;
  return (
    <Frame c={c} bg={c.secondary}>
      <Header c={c} color={text} />
      <div style={flex({ flexDirection: 'column', gap: c.story ? 40 : 18, position: 'relative' })}>
        <Photo c={c} height={c.story ? 900 : 360} />
        {promo && (
          <div style={flex({ position: 'absolute', top: 28, left: 28, background: c.primary, color: onColor(c.primary), fontSize: 40, fontWeight: 900, padding: '14px 28px', borderRadius: 999 })}>
            {pct ? `PROMOÇÃO · -${pct}%` : 'PROMOÇÃO'}
          </div>
        )}
        <div style={flex({ flexDirection: 'column', gap: 10 })}>
          <div style={flex({ fontSize: c.story ? 76 : 54, fontWeight: 900, color: text, lineHeight: 1.05 })}>{nb(r.title)}</div>
          {r.subtitle && (
            <div style={{ display: 'block', fontSize: c.story ? 36 : 28, color: text, opacity: 0.8, lineHeight: 1.3, maxHeight: c.story ? 140 : 37, overflow: 'hidden' }}>{nb(r.subtitle)}</div>
          )}
        </div>
        {r.priceCents != null && (
          <div style={flex({ alignItems: 'center', gap: 24 })}>
            {promo && r.oldPriceCents ? (
              <div style={flex({ fontSize: c.story ? 44 : 34, color: text, opacity: 0.7, textDecoration: 'line-through' })}>{`de ${brl(r.oldPriceCents)}`}</div>
            ) : null}
            <div style={flex({ background: c.primary, color: onColor(c.primary), fontSize: c.story ? 84 : 58, fontWeight: 900, padding: '8px 28px', borderRadius: 24 })}>
              {promo && r.oldPriceCents ? `por ${brl(r.priceCents)}` : brl(r.priceCents)}
            </div>
          </div>
        )}
      </div>
      <Footer c={c} color={text} />
    </Frame>
  );
}

/** Cupom: o código como um "ticket" grande. */
function CouponArt({ c }: { c: Ctx }) {
  const { r } = c;
  const text = onColor(c.primary);
  return (
    <Frame c={c} bg={c.primary}>
      <Header c={c} color={text} onPrimary />
      <div style={flex({ flexDirection: 'column', alignItems: 'center', gap: c.story ? 56 : 28 })}>
        <div style={flex({ fontSize: c.story ? 84 : 66, fontWeight: 900, color: text, textAlign: 'center', lineHeight: 1.05, justifyContent: 'center' })}>{nb(r.title)}</div>
        <div
          style={flex({
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
            background: '#ffffff',
            border: `8px dashed ${c.secondary}`,
            borderRadius: 40,
            padding: c.story ? '56px 64px' : '36px 56px',
          })}
        >
          <div style={flex({ fontSize: 30, fontWeight: 700, color: '#52525b', letterSpacing: 6 })}>USE O CUPOM</div>
          <div style={flex({ fontSize: r.code && r.code.length > 10 ? 96 : 128, fontWeight: 900, color: '#111111', letterSpacing: 4 })}>{r.code || 'CUPOM'}</div>
          {r.subtitle && <div style={flex({ fontSize: 34, color: '#3f3f46', textAlign: 'center', justifyContent: 'center', maxWidth: 820 })}>{nb(r.subtitle)}</div>}
        </div>
        {r.validity && <div style={flex({ fontSize: 32, fontWeight: 700, color: text, opacity: 0.85 })}>{r.validity}</div>}
      </div>
      <Footer c={c} color={text} />
    </Frame>
  );
}

/** Frete grátis: chamada grande. */
function DeliveryArt({ c }: { c: Ctx }) {
  const { r } = c;
  const text = onColor(c.primary);
  return (
    <Frame c={c} bg={c.primary}>
      <Header c={c} color={text} onPrimary />
      <div style={flex({ flexDirection: 'column', gap: 28 })}>
        <div style={flex({ fontSize: c.story ? 170 : 150, fontWeight: 900, color: text, lineHeight: 0.95, flexDirection: 'column' })}>
          {r.title.split('\n').map((line, i) => (
            <span key={i}>{line}</span>
          ))}
        </div>
        {r.subtitle && <div style={flex({ fontSize: c.story ? 48 : 42, color: text, fontWeight: 700, lineHeight: 1.25 })}>{nb(r.subtitle)}</div>}
        {r.code && (
          <div style={flex({ alignSelf: 'flex-start', background: c.secondary, color: onColor(c.secondary), fontSize: 44, fontWeight: 900, padding: '14px 32px', borderRadius: 999 })}>
            {`Cupom ${r.code}`}
          </div>
        )}
        {r.validity && <div style={flex({ fontSize: 32, color: text, opacity: 0.85 })}>{r.validity}</div>}
      </div>
      <Footer c={c} color={text} />
    </Frame>
  );
}

export function renderArt(r: ArtRequest, size: { width: number; height: number }, qr: string | null, image: string | null) {
  const c: Ctx = {
    r,
    story: r.format === 'story',
    W: size.width,
    H: size.height,
    primary: safe(r.brand.primary, '#FFCC00'),
    secondary: safe(r.brand.secondary, '#111111'),
    qr,
    image,
  };
  if (r.template === 'cupom') return <CouponArt c={c} />;
  if (r.template === 'frete') return <DeliveryArt c={c} />;
  return <ProductArt c={c} promo={r.template === 'promocao'} />;
}
