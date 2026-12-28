'use client';

import { Bike, ChartNoAxesColumn, Check, ChevronLeft, ChevronRight, LayoutGrid, Maximize, MonitorSmartphone, Star, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import { OxeLogo } from '@/components/site/oxe-logo';
import { SalesWhatsApp } from '@/components/site/sales';
import { tenantPath } from '@/lib/catalog-path';
import { PLATFORM_NAME } from '@/lib/platform';
import type { Presentation } from '@/lib/presentations';

const OUR_PARTS = ['Tela inicial', 'Categorias'] as const;
type OurPart = (typeof OUR_PARTS)[number];

const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const W = 375;
const H = 812;

/** Celular que encolhe para caber no espaço que sobrou, sem mudar o tamanho da tela de dentro. */
function Phone({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.height / (H + 20), e.contentRect.width / (W + 20))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className={`relative min-h-0 min-w-0 flex-1 ${className}`}>
      <div
        className="absolute left-1/2 top-1/2 overflow-hidden rounded-[44px] border-[10px] border-zinc-950 bg-zinc-950 shadow-2xl"
        style={{ width: W + 20, height: H + 20, transform: `translate(-50%, -50%) scale(${scale})`, visibility: scale ? 'visible' : 'hidden' }}
      >
        <div className="h-full w-full overflow-hidden rounded-[34px] bg-white">{children}</div>
      </div>
    </div>
  );
}

function Shot({ src, alt }: { src: string; alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- captura de tela local, já no tamanho certo
  return <img src={src} alt={alt} className="h-full w-full object-cover object-top" />;
}

function Facts({ items, light = false }: { items: string[]; light?: boolean }) {
  return (
    <ul className="space-y-2 text-[15px] leading-snug lg:space-y-4 lg:text-xl">
      {items.map((t) => (
        <li key={t} className="flex gap-3">
          {light ? <Check aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-[#FFCC00] lg:h-6 lg:w-6" /> : <span aria-hidden className="mt-2.5 h-0.5 w-4 shrink-0 bg-zinc-500 lg:mt-3.5" />}
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

const GAINS: { icon: LucideIcon; title: string; text: string; wide?: boolean }[] = [
  { icon: LayoutGrid, title: 'Um quadro só', text: 'Pedido do link, do WhatsApp, do telefone e do balcão na mesma tela, do “novo” ao “entregue”.', wide: true },
  { icon: UtensilsCrossed, title: 'Mesas e comandas', text: 'O garçom lança, a cozinha recebe, a conta fecha certa.' },
  { icon: Bike, title: 'Entregador no celular', text: 'Rota pronta, valor a cobrar e o mapa de cada entrega.' },
  { icon: Star, title: 'Pontos e cupons', text: 'Um motivo para o cliente pedir de novo.' },
  { icon: MonitorSmartphone, title: 'Totem e TV', text: 'O cliente pede sozinho no salão e vê as ofertas na tela.' },
  { icon: ChartNoAxesColumn, title: 'Você vê o que vende', text: 'Sabor campeão, horário de pico e quanto entrou, sem fazer conta no papel.', wide: true },
];

export function Deck({ p }: { p: Presentation }) {
  const [at, setAt] = useState(0);
  const [shot, setShot] = useState(0);
  /** no celular cabe um lado por vez */
  const [side, setSide] = useState<'today' | 'ours'>('today');
  const [perDay, setPerDay] = useState(20);
  /** a taxa que o cliente já paga: fica com a loja (mesmo total) ou vira preço menor */
  const [keep, setKeep] = useState(true);
  const demo = `${tenantPath(p.demo.tenant)}/${p.demo.store}`;
  /** a loja abre dentro do celular desenhado: sem a barra de rolagem do computador */
  const tidyDemo = (e: SyntheticEvent<HTMLIFrameElement>) => {
    // folha de estilo à parte: mexer no HTML antes de o React montar a página causa erro de hidratação
    const win = e.currentTarget.contentWindow as (Window & typeof globalThis) | null;
    if (win) {
      const sheet = new win.CSSStyleSheet();
      sheet.replaceSync('html{scrollbar-width:none}');
      win.document.adoptedStyleSheets = [sheet];
    }
    if (goal.current === 'Categorias') setTimeout(showCategories, 600);
  };
  const frame = useRef<HTMLIFrameElement>(null);
  /** parte da loja que o celular da direita deve mostrar */
  const goal = useRef<OurPart>('Tela inicial');
  const [part, setPart] = useState<OurPart>('Tela inicial');
  const showCategories = () => {
    const doc = frame.current?.contentDocument;
    const title = [...(doc?.querySelectorAll('h2') ?? [])].find((h) => h.textContent === 'Categorias');
    const bar = doc?.querySelector('nav')?.getBoundingClientRect().height ?? 0;
    const win = frame.current?.contentWindow;
    if (title && win) win.scrollTo({ top: win.scrollY + title.getBoundingClientRect().top - bar - 12, behavior: 'smooth' });
    return !!title;
  };
  const showPart = (next: OurPart) => {
    goal.current = next;
    setPart(next);
    const win = frame.current?.contentWindow;
    if (!win) return;
    // dentro de uma categoria ou com uma pizza aberta: recomeça da tela inicial
    const home = !win.document.querySelector('[role=dialog]') && [...win.document.querySelectorAll('h2')].some((h) => h.textContent === 'Categorias');
    if (!home) win.location.replace(demo);
    else if (next === 'Categorias') showCategories();
    else win.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const names = ['Início', 'Lado a lado', ...(p.fee ? ['A conta'] : []), 'O que você ganha', 'Está pronta'];
  const last = names.length - 1;
  const go = useCallback((n: number) => setAt(Math.max(0, Math.min(last, n))), [last]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') go(at + 1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(at - 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [at, go]);

  const now = names[at];
  const today = p.today[shot];
  const vars = { '--c': p.color, '--d': p.colorDark } as CSSProperties;
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch(() => {});
  const enter = 'motion-safe:animate-[deck-in_.6s_cubic-bezier(.2,.8,.2,1)_both]';

  return (
    <main style={vars} className="flex h-dvh flex-col overflow-hidden bg-[var(--d)] text-white">
      <style>{'@keyframes deck-in{from{opacity:0;transform:translateY(28px)}}@keyframes deck-left{from{transform:translateX(-100%)}}@keyframes deck-right{from{transform:translateX(100%)}}'}</style>

      <div className="relative min-h-0 flex-1">
        {now === 'Início' && (
          <section className="absolute inset-0 flex flex-col justify-center overflow-hidden bg-[var(--c)] px-6 md:px-[7vw]">
            <div className={`flex items-center gap-4 ${enter}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- logo da loja */}
              <img src={p.logo} alt="" className="h-20 w-20 rounded-full border-4 border-white object-cover md:h-28 md:w-28" />
              <OxeLogo size={76} />
            </div>
            <h1 className={`mt-6 text-[17vw] font-black leading-[.88] tracking-[-.05em] md:text-[14.5vw] ${enter}`}>{p.name}</h1>
            <p className={`mt-5 max-w-3xl text-xl font-bold leading-snug md:mt-8 md:text-4xl ${enter}`}>O cardápio que vocês usam hoje e o que já deixamos pronto. Lado a lado.</p>
            <button type="button" onClick={() => go(1)} className={`mt-8 inline-flex w-fit items-center gap-2 rounded-full bg-[#FFCC00] px-8 py-4 text-lg font-black text-zinc-950 hover:bg-white md:text-2xl ${enter}`}>
              Ver agora <ChevronRight aria-hidden className="h-6 w-6" />
            </button>
          </section>
        )}

        {/* fica montado: a loja carrega enquanto a capa está na tela e não perde a pizza montada */}
        <section aria-hidden={now !== 'Lado a lado'} className={`absolute inset-0 flex-col ${now === 'Lado a lado' ? 'flex' : 'hidden'}`}>
          <div className="flex shrink-0 gap-1 bg-zinc-950 p-2 md:hidden">
            {(['today', 'ours'] as const).map((s) => (
              <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className={`min-h-11 flex-1 rounded-lg text-sm font-bold ${side === s ? 'bg-white text-zinc-950' : 'text-zinc-300'}`}>
                {s === 'today' ? 'Outros aplicativos' : `Na ${PLATFORM_NAME}`}
              </button>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 md:grid-cols-2">
            <div className={`min-h-0 flex-col gap-3 bg-zinc-300 p-4 text-zinc-900 motion-safe:animate-[deck-left_.6s_cubic-bezier(.2,.8,.2,1)_both] md:flex md:p-6 lg:p-8 ${side === 'today' ? 'flex' : 'hidden'}`}>
              <h2 className="hidden shrink-0 text-3xl font-black tracking-tight md:block lg:text-5xl">Outros aplicativos</h2>
              <div className="flex shrink-0 gap-2">
                {p.today.map((t, i) => (
                  <button key={t.label} type="button" aria-pressed={shot === i} onClick={() => setShot(i)} className={`min-h-11 rounded-full px-4 text-sm font-bold ${shot === i ? 'bg-zinc-900 text-white' : 'bg-white/70 text-zinc-900 hover:bg-white'}`}>
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row lg:items-center">
                <Phone className="lg:self-stretch"><Shot src={today.image} alt={today.alt} /></Phone>
                <div className="shrink-0 lg:w-[38%]"><Facts items={today.facts} /></div>
              </div>
            </div>
            <div className={`min-h-0 flex-col gap-3 bg-[var(--c)] p-4 motion-safe:animate-[deck-right_.6s_cubic-bezier(.2,.8,.2,1)_both] md:flex md:p-6 lg:p-8 ${side === 'ours' ? 'flex' : 'hidden'}`}>
              <h2 className="hidden shrink-0 text-3xl font-black tracking-tight md:block lg:text-5xl">Na {PLATFORM_NAME}</h2>
              <div className="flex shrink-0 gap-2">
                {OUR_PARTS.map((t) => (
                  <button key={t} type="button" aria-pressed={part === t} onClick={() => showPart(t)} className={`min-h-11 rounded-full px-4 text-sm font-bold ${part === t ? 'bg-white text-zinc-950' : 'bg-[var(--d)] text-white hover:bg-black/60'}`}>
                    {t}
                  </button>
                ))}
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row lg:items-center">
                <Phone className="lg:self-stretch"><iframe ref={frame} src={demo} onLoad={tidyDemo} title={`Loja ${p.name} na ${PLATFORM_NAME}`} className="h-full w-full border-0" /></Phone>
                <div className="shrink-0 lg:w-[38%]">
                  <p className="mb-2 font-bold leading-snug text-[#FFE27A] lg:mb-5 lg:text-xl">Está funcionando: toque e monte uma pizza.</p>
                  <Facts items={p.ours} light />
                </div>
              </div>
            </div>
          </div>
        </section>

        {now === 'A conta' && p.fee && (
          <section className="absolute inset-0 grid overflow-y-auto md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="hidden min-h-0 bg-zinc-300 p-8 motion-safe:animate-[deck-left_.6s_cubic-bezier(.2,.8,.2,1)_both] md:flex"><Phone><Shot src={p.fee.image} alt={p.fee.alt} /></Phone></div>
            <div className="flex flex-col justify-center gap-5 bg-[var(--c)] p-6 md:p-10 lg:px-14 lg:py-8">
              <h2 className={`text-balance text-4xl font-black leading-[.95] tracking-[-.03em] md:text-5xl xl:text-[3.4vw] ${enter}`}>A mesma pizza, duas contas.</h2>
              <div role="group" aria-label="O que fazer com a taxa" className={`flex flex-wrap gap-2 ${enter}`}>
                {([[true, 'Ficar com a diferença'], [false, 'Baixar o preço da pizza']] as const).map(([v, label]) => (
                  <button key={label} type="button" aria-pressed={keep === v} onClick={() => setKeep(v)} className={`min-h-11 rounded-full px-5 text-sm font-bold lg:text-base ${keep === v ? 'bg-white text-zinc-950' : 'bg-[var(--d)] text-white hover:bg-black/60'}`}>
                    {label}
                  </button>
                ))}
              </div>
              <div className={`grid grid-cols-2 gap-3 ${enter}`}>
                <div className="rounded-2xl bg-zinc-300 p-4 lg:p-5 text-zinc-900">
                  <p className="font-bold">Outros aplicativos</p>
                  <p className="mt-1 whitespace-nowrap text-[7vw] font-black tabular-nums tracking-tight md:text-3xl lg:text-6xl">{money(p.fee.priceCents + (keep ? 0 : p.fee.feeCents))}</p>
                  <p className="mt-2 text-sm lg:text-base">
                    {keep ? `ficam com você. O cliente paga ${money(p.fee.priceCents + p.fee.feeCents)}, com a taxa` : `${p.fee.item} + ${p.fee.feeName.toLowerCase()} de ${money(p.fee.feeCents)}`}
                  </p>
                </div>
                <div className="rounded-2xl bg-white p-4 text-[var(--d)] lg:p-5">
                  <p className="font-bold">Na {PLATFORM_NAME}</p>
                  <p className="mt-1 whitespace-nowrap text-[7vw] font-black tabular-nums tracking-tight md:text-3xl lg:text-6xl">{money(p.fee.priceCents + (keep ? p.fee.feeCents : 0))}</p>
                  <p className="mt-2 text-sm lg:text-base">{keep ? 'ficam com você. O cliente paga o mesmo de hoje' : `${p.fee.item}, sem taxa de serviço`}</p>
                </div>
              </div>
              <div className={enter}>
                <p className="leading-none">
                  <strong className="block whitespace-nowrap text-[13vw] font-black tabular-nums tracking-[-.04em] text-[#FFCC00] md:text-6xl lg:text-8xl">{money(perDay * 30 * p.fee.feeCents)}</strong>
                  <span className="mt-3 block text-balance text-2xl font-black tracking-tight lg:text-4xl">{keep ? 'a mais no seu bolso, todo mês.' : 'a menos na conta dos seus clientes, todo mês.'}</span>
                </p>
                <label htmlFor="por-dia" className="mt-5 block text-lg font-bold">Vendendo {perDay} {p.fee.unit} por dia pelo link</label>
                <input id="por-dia" type="range" min={5} max={100} step={5} value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} className="h-11 w-full accent-[#FFCC00]" />
                <p className="text-sm text-white/90">Exemplo com 30 dias{keep ? ', se a taxa de hoje fica com o aplicativo' : ''}. Não inclui mensalidade.</p>
              </div>
            </div>
          </section>
        )}

        {now === 'O que você ganha' && (
          <section className="absolute inset-0 overflow-y-auto bg-[#FFCC00] text-zinc-950">
            <div className="flex min-h-full flex-col justify-center gap-6 p-6 md:gap-8 md:p-10 lg:px-[6vw]">
              <h2 className={`max-w-5xl text-4xl font-black leading-[.95] tracking-[-.03em] md:text-6xl lg:text-7xl ${enter}`}>E a pizzaria inteira entra junto.</h2>
              <ul className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-4 ${enter}`}>
                {GAINS.map((g) => (
                  <li key={g.title} className={`rounded-2xl p-5 lg:p-6 ${g.wide ? 'bg-[var(--c)] text-white lg:col-span-2' : 'bg-white'}`}>
                    <g.icon aria-hidden className="h-7 w-7 lg:h-9 lg:w-9" />
                    <h3 className="mt-3 text-xl font-black tracking-tight lg:text-2xl">{g.title}</h3>
                    <p className="mt-1 text-[15px] leading-snug lg:text-lg">{g.text}</p>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        {now === 'Está pronta' && (
          <section className="absolute inset-0 overflow-y-auto bg-[var(--c)]">
            <div className="flex min-h-full flex-col justify-center gap-7 p-6 md:gap-10 md:p-10 lg:px-[6vw]">
              <h2 className={`text-5xl font-black leading-[.9] tracking-[-.04em] md:text-7xl lg:text-[8vw] ${enter}`}>Já está montada.</h2>
              <dl className={`grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4 ${enter}`}>
                {p.ready.map((r) => (
                  <div key={r.label} className="flex flex-col-reverse justify-end border-t-4 border-[#FFCC00] pt-3">
                    <dt className="text-[15px] leading-snug lg:text-xl">{r.label}</dt>
                    <dd className="text-5xl font-black tabular-nums tracking-tight lg:text-7xl">{r.value}</dd>
                  </div>
                ))}
              </dl>
              <div className={enter}>
                <h3 className="text-xl font-black lg:text-3xl">Para começar a vender</h3>
                <ol className="mt-3 grid gap-3 text-[15px] leading-snug md:grid-cols-3 lg:text-xl">
                  {p.next.map((t, i) => (
                    <li key={t} className="flex gap-3"><span className="font-black text-[#FFCC00]">{i + 1}.</span>{t}</li>
                  ))}
                </ol>
              </div>
              <div className={`flex flex-wrap gap-3 ${enter}`}>
                <a href={demo} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center rounded-full bg-[#FFCC00] px-8 text-lg font-black text-zinc-950 hover:bg-white">Abrir a loja</a>
                <SalesWhatsApp className="rounded-full!">Quero para a minha loja</SalesWhatsApp>
              </div>
            </div>
          </section>
        )}
      </div>

      <nav aria-label="Partes da apresentação" className="flex shrink-0 items-center gap-2 bg-zinc-950 px-3 py-2 md:px-5">
        <button type="button" aria-label="Voltar" disabled={at === 0} onClick={() => go(at - 1)} className="grid h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"><ChevronLeft aria-hidden /></button>
        <ol className="flex min-w-0 flex-1 justify-center gap-1 md:gap-2">
          {names.map((n, i) => (
            <li key={n}>
              <button type="button" aria-label={n} aria-current={at === i ? 'step' : undefined} onClick={() => go(i)} className={`flex h-11 min-w-9 items-center justify-center rounded-full px-3 text-sm font-bold ${at === i ? 'bg-white text-zinc-950' : 'text-zinc-300 hover:text-white'}`}>
                <span aria-hidden className="lg:hidden">{i + 1}</span><span aria-hidden className="hidden lg:inline">{n}</span>
              </button>
            </li>
          ))}
        </ol>
        <button type="button" aria-label="Tela cheia" onClick={full} className="hidden h-11 w-11 place-items-center rounded-full bg-white/10 hover:bg-white/20 md:grid"><Maximize aria-hidden className="h-5 w-5" /></button>
        <button type="button" aria-label="Avançar" disabled={at === last} onClick={() => go(at + 1)} className="grid h-11 w-11 place-items-center rounded-full bg-[#FFCC00] text-zinc-950 hover:bg-white disabled:opacity-30"><ChevronRight aria-hidden /></button>
      </nav>
    </main>
  );
}
