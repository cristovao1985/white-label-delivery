/* eslint-disable @next/next/no-img-element -- imagens desenhadas pelo gerador (satori), não pelo navegador */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import QRCode from 'qrcode';
import type { CSSProperties, ReactNode } from 'react';
import { MODULES } from '@/components/site/business';
import { PLATFORM_LOGO_TEXT, PLATFORM_NAME } from '@/lib/platform';
import { brl, num, savings, whatsappDigits, type SalesConfig } from '@/lib/sales';

/**
 * POST /api/vendas/imagem → PNG para atrair empresas (Instagram, status do WhatsApp).
 * Só o super admin: o token da plataforma é conferido na API.
 * Corpo: { template, format: 'feed' | 'story', config: SalesConfig }
 */
const API = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

const SALES_TEMPLATES = ['modulos', 'comissao', 'marca', 'rotas', 'convite'] as const;
type Template = (typeof SALES_TEMPLATES)[number];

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

const Y = '#FFCC00';
const INK = '#111111';
const flex = (s: CSSProperties = {}): CSSProperties => ({ display: 'flex', ...s });

interface Ctx {
  c: SalesConfig;
  story: boolean;
  W: number;
  H: number;
  qr: string | null;
}

function Logo({ dark = false, size = 44 }: { dark?: boolean; size?: number }) {
  return (
    <div style={flex({ alignSelf: 'flex-start', background: dark ? INK : Y, color: dark ? Y : INK, fontSize: size, fontWeight: 900, padding: `${size * 0.2}px ${size * 0.35}px`, borderRadius: size * 0.3 })}>
      {PLATFORM_LOGO_TEXT}
    </div>
  );
}

function Footer({ x, color }: { x: Ctx; color: string }) {
  const { c } = x;
  const line = [c.sellerWhatsapp.trim() && `WhatsApp ${c.sellerWhatsapp.trim()}`, c.sellerInstagram.trim()].filter(Boolean).join('  ·  ');
  return (
    <div style={flex({ alignItems: 'center', justifyContent: 'space-between', gap: 24 })}>
      <div style={flex({ flexDirection: 'column', gap: 6, flex: 1 })}>
        <div style={flex({ fontSize: 34, fontWeight: 900, color })}>{c.sellerName.trim() || PLATFORM_NAME}</div>
        {line && <div style={flex({ fontSize: 26, color, opacity: 0.8 })}>{line}</div>}
      </div>
      {x.qr && (
        <div style={flex({ background: '#ffffff', padding: 12, borderRadius: 20 })}>
          <img src={x.qr} width={x.story ? 190 : 130} height={x.story ? 190 : 130} alt="" />
        </div>
      )}
    </div>
  );
}

function Frame({ x, bg, children }: { x: Ctx; bg: string; children: ReactNode }) {
  return (
    <div style={flex({ width: x.W, height: x.H, background: bg, padding: 64, flexDirection: 'column', justifyContent: 'space-between', fontFamily: 'Inter' })}>{children}</div>
  );
}

const Check = ({ color = INK, bg = Y, size = 40 }: { color?: string; bg?: string; size?: number }) => (
  <div style={flex({ width: size, height: size, borderRadius: size, background: bg, color, alignItems: 'center', justifyContent: 'center', fontSize: size * 0.6, fontWeight: 900, flexShrink: 0 })}>
    {/* check desenhado (a fonte do gerador não tem o símbolo ✓) */}
    <div style={{ width: size * 0.24, height: size * 0.46, borderRight: `${Math.max(3, size * 0.11)}px solid ${color}`, borderBottom: `${Math.max(3, size * 0.11)}px solid ${color}`, transform: 'rotate(45deg)', marginTop: -size * 0.1 }} />
  </div>
);

function List({ items, color, x }: { items: string[]; color: string; x: Ctx }) {
  return (
    <div style={flex({ flexDirection: 'column', gap: x.story ? 30 : 20 })}>
      {items.map((t) => (
        <div key={t} style={flex({ alignItems: 'center', gap: 20 })}>
          <Check />
          <div style={flex({ fontSize: x.story ? 42 : 36, fontWeight: 700, color, lineHeight: 1.2 })}>{t}</div>
        </div>
      ))}
    </div>
  );
}

function Modules({ x }: { x: Ctx }) {
  const mods = MODULES.slice(0, x.story ? 12 : 10);
  return (
    <Frame x={x} bg={INK}>
      <Logo />
      <div style={flex({ flexDirection: 'column', gap: x.story ? 40 : 28 })}>
        <div style={flex({ fontSize: x.story ? 84 : 66, fontWeight: 900, color: '#ffffff', lineHeight: 1.05 })}>Tudo o que o seu delivery precisa</div>
        <div style={flex({ flexWrap: 'wrap', gap: 14 })}>
          {mods.map((m) => (
            <div
              key={m.title}
              style={flex({
                width: x.story ? (x.W - 128 - 14) / 2 : (x.W - 128 - 14) / 2,
                background: 'rgba(255,255,255,0.08)',
                borderRadius: 20,
                padding: '18px 20px',
                gap: 14,
                alignItems: 'center',
              })}
            >
              <Check size={34} />
              <div style={flex({ fontSize: x.story ? 30 : 25, fontWeight: 700, color: '#ffffff', lineHeight: 1.15 })}>{m.title}</div>
            </div>
          ))}
        </div>
      </div>
      <Footer x={x} color="#ffffff" />
    </Frame>
  );
}

function Commission({ x }: { x: Ctx }) {
  const s = savings(x.c);
  const has = s.orders > 0 && s.ticket > 0 && s.pct > 0;
  return (
    <Frame x={x} bg={Y}>
      <Logo dark />
      <div style={flex({ flexDirection: 'column', gap: x.story ? 40 : 26 })}>
        <div style={flex({ fontSize: x.story ? 92 : 74, fontWeight: 900, color: INK, lineHeight: 1.02 })}>Pare de pagar comissão em todo pedido</div>
        {has ? (
          <div style={flex({ flexDirection: 'column', gap: 10, background: INK, borderRadius: 36, padding: x.story ? 48 : 36 })}>
            <div style={flex({ fontSize: x.story ? 34 : 28, color: '#ffffff', opacity: 0.8 })}>
              {`Com ${s.migrate}% dos seus ${s.orders.toLocaleString('pt-BR')} pedidos/mês no seu canal:`}
            </div>
            <div style={flex({ fontSize: x.story ? 100 : 82, fontWeight: 900, color: Y })}>{`+${brl(s.commissionSaved)}`}</div>
            <div style={flex({ fontSize: x.story ? 38 : 32, fontWeight: 700, color: '#ffffff' })}>por mês que deixam de ir para comissão</div>
            <div style={flex({ fontSize: 22, color: '#ffffff', opacity: 0.6, marginTop: 6 })}>{`Exemplo: ticket de ${brl(s.ticket)} e comissão de ${s.pct}%.`}</div>
          </div>
        ) : (
          <List x={x} color={INK} items={['Seu cardápio com a sua marca', 'O pedido vem direto para você', 'Sem comissão por pedido']} />
        )}
      </div>
      <Footer x={x} color={INK} />
    </Frame>
  );
}

function Brand({ x }: { x: Ctx }) {
  return (
    <Frame x={x} bg="#ffffff">
      <Logo dark />
      <div style={flex({ flexDirection: 'column', gap: x.story ? 48 : 30 })}>
        <div style={flex({ flexDirection: 'column', fontSize: x.story ? 96 : 76, fontWeight: 900, color: INK, lineHeight: 1.02 })}>
          <span>Seu delivery</span>
          <div style={flex({ gap: 18 })}>
            <span>com a</span>
            <span style={{ background: Y, padding: '0 16px', borderRadius: 16 }}>sua marca</span>
          </div>
        </div>
        <List
          x={x}
          color={INK}
          items={['Cardápio online com seu logo e link', 'Site, WhatsApp, balcão e iFood num quadro', 'Cupons e artes para o Instagram', 'App para a loja e para o cliente']}
        />
      </div>
      <Footer x={x} color={INK} />
    </Frame>
  );
}

function Routes({ x }: { x: Ctx }) {
  const stops = ['Rua das Flores, 120', 'Av. Brasil, 845', 'Rua Sete, 33'];
  return (
    <Frame x={x} bg={INK}>
      <Logo />
      <div style={flex({ flexDirection: 'column', gap: x.story ? 44 : 28 })}>
        <div style={flex({ fontSize: x.story ? 88 : 68, fontWeight: 900, color: '#ffffff', lineHeight: 1.04 })}>O motoboy sai sabendo a ordem certa</div>
        <div style={flex({ flexDirection: 'column', gap: 12, background: '#ffffff', borderRadius: 28, padding: 28 })}>
          {stops.map((st, i) => (
            <div key={st} style={flex({ alignItems: 'center', gap: 18 })}>
              <div style={flex({ width: 48, height: 48, borderRadius: 48, background: INK, color: '#ffffff', alignItems: 'center', justifyContent: 'center', fontSize: 26, fontWeight: 900 })}>
                {String(i + 1)}
              </div>
              <div style={flex({ fontSize: 32, fontWeight: 700, color: INK })}>{st}</div>
            </div>
          ))}
        </div>
        <List x={x} color="#ffffff" items={['Rota mais curta calculada', 'Rota impressa e no WhatsApp', 'Cliente vê quando o pedido está chegando']} />
      </div>
      <Footer x={x} color="#ffffff" />
    </Frame>
  );
}

function Invite({ x }: { x: Ctx }) {
  const trial = num(x.c.trialDays);
  return (
    <Frame x={x} bg={Y}>
      <Logo dark size={56} />
      <div style={flex({ flexDirection: 'column', gap: x.story ? 40 : 26 })}>
        <div style={flex({ fontSize: x.story ? 104 : 84, fontWeight: 900, color: INK, lineHeight: 1 })}>{trial > 0 ? `Teste grátis por ${trial} dias` : 'Vamos montar o seu delivery?'}</div>
        <div style={flex({ fontSize: x.story ? 44 : 38, fontWeight: 700, color: INK, lineHeight: 1.25 })}>
          Montamos com você: marca, lojas e cardápio. Sem comissão por pedido.
        </div>
        <div style={flex({ alignSelf: 'flex-start', background: INK, color: Y, fontSize: x.story ? 44 : 38, fontWeight: 900, padding: '18px 36px', borderRadius: 999 })}>
          Chame no WhatsApp
        </div>
      </div>
      <Footer x={x} color={INK} />
    </Frame>
  );
}

const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');

export async function POST(req: Request) {
  const auth = req.headers.get('authorization');
  if (!auth?.startsWith('Bearer ')) return new Response('Não autorizado', { status: 401 });
  const me = await fetch(`${API}/platform/auth/me`, { headers: { authorization: auth } }).catch(() => null);
  if (!me?.ok) return new Response('Não autorizado', { status: 401 });

  let body: { template?: string; format?: string; config?: Partial<SalesConfig> };
  try {
    body = await req.json();
  } catch {
    return new Response('Corpo inválido', { status: 400 });
  }
  const template = (SALES_TEMPLATES as readonly string[]).includes(body.template ?? '') ? (body.template as Template) : 'modulos';
  const story = body.format === 'story';
  const raw = body.config ?? {};
  const c = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, clip(v, 400)])) as unknown as SalesConfig;
  for (const k of ['sellerName', 'sellerWhatsapp', 'sellerEmail', 'sellerInstagram', 'trialDays', 'ordersPerMonth', 'avgTicket', 'commissionPct', 'migratePct', 'monthly'] as const) c[k] ??= '';
  const wa = whatsappDigits(c.sellerWhatsapp);
  const qr = wa ? await QRCode.toDataURL(`https://wa.me/${wa}`, { margin: 1, width: 400 }) : null;

  const W = 1080;
  const H = story ? 1920 : 1350; // feed vertical 4:5 (ocupa mais tela no Instagram)
  const x: Ctx = { c, story, W, H, qr };
  const art =
    template === 'comissao' ? <Commission x={x} /> : template === 'marca' ? <Brand x={x} /> : template === 'rotas' ? <Routes x={x} /> : template === 'convite' ? <Invite x={x} /> : <Modules x={x} />;
  return new ImageResponse(art, { width: W, height: H, fonts: await loadFonts() });
}
