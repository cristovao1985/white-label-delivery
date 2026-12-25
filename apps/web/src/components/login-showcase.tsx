'use client';

import { BellRing, Bike, Check, ChefHat, ChevronLeft, ChevronRight, Gift, MessageCircle, Pause, Play, Smartphone, Sparkles, Store, Trophy, Tv, type LucideIcon } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { OxeLogo } from '@/components/site/oxe-logo';

const SLIDE_MS = 7000;

/** As cores da casa, uma por slide: fundo, texto, cartões e o cartão em destaque. */
const tone = (bg: string, fg: string, card: string, cardFg: string, on: string, onFg: string) =>
  ({ '--bg': bg, '--fg': fg, '--card': card, '--card-fg': cardFg, '--on': on, '--on-fg': onFg }) as CSSProperties;
const TONES = [
  tone('#ffcc00', '#18181b', '#ffffff', '#18181b', '#18181b', '#ffffff'),
  tone('#ffffff', '#18181b', '#f4f4f5', '#18181b', '#ffcc00', '#18181b'),
  tone('#18181b', '#ffffff', '#ffffff', '#18181b', '#ffcc00', '#18181b'),
];

const Row = ({ icon: Icon, title, text, end, on }: { icon: LucideIcon; title: string; text: string; end?: string; on?: boolean }) => (
  <div className={`flex items-center gap-3 rounded-xl p-3 ${on ? 'bg-(--on) text-(--on-fg)' : 'bg-(--card) text-(--card-fg)'}`}>
    <span className={`grid size-9 shrink-0 place-items-center rounded-lg bg-current/10`}>
      <Icon className="size-5" />
    </span>
    <span className="min-w-0 flex-1">
      <strong className="block truncate text-sm">{title}</strong>
      <span className="block truncate text-xs opacity-70">{text}</span>
    </span>
    {end && <span className="text-xs font-semibold whitespace-nowrap">{end}</span>}
  </div>
);

/** Só o que o sistema já faz. Mudou um módulo? Ajuste aqui e em components/site/business.tsx. */
const SLIDES: { title: string; text: string; art: ReactNode }[] = [
  {
    title: 'Todos os pedidos num lugar só',
    text: 'Site, WhatsApp, balcão, mesa, iFood, 99Food e Quero no mesmo quadro, com impressão e aviso sonoro.',
    art: (
      <>
        <Row icon={BellRing} title="#129 · 2× X-Bacon" text="Pedido novo, pelo cardápio online" end="agora" on />
        <Row icon={ChefHat} title="#126 · Açaí 500 ml" text="Fazendo, veio do WhatsApp" end="8 min" />
        <Row icon={Bike} title="#124 · Combo Família" text="Saiu para entrega" end="21 min" />
      </>
    ),
  },
  {
    title: 'Um robô que atende no WhatsApp',
    text: 'Ele responde, tira dúvidas do cardápio e lança o pedido. Quando precisa, chama a sua equipe.',
    art: (
      <>
        <p className="max-w-[80%] self-start rounded-2xl rounded-tl-sm bg-(--card) px-4 py-2.5 text-sm text-(--card-fg)">Boa noite! Quero uma pizza grande de calabresa</p>
        <p className="max-w-[80%] self-end rounded-2xl rounded-tr-sm bg-(--on) px-4 py-2.5 text-sm text-(--on-fg)">Boa noite! Entrega ou retirada? E a forma de pagamento?</p>
        <Row icon={Check} title="Pedido #130 enviado para a loja" text="Lançado pelo robô, esperando o seu aceite" />
      </>
    ),
  },
  {
    title: 'Entregas na ordem certa',
    text: 'Fila de quem está na loja, chamada pelo aplicativo do entregador, rota mais curta e acerto no fim do dia.',
    art: (
      <>
        <Row icon={Bike} title="Ana" text="Na loja, primeira da fila" end="Chamar" on />
        <Row icon={Store} title="Bruno" text="Na loja, segundo da fila" end="há 6 min" />
        <Row icon={Smartphone} title="Caio" text="Voltando da última entrega" end="em rota" />
      </>
    ),
  },
  {
    title: 'Cozinha, totem e TV conversando',
    text: 'O cliente pede no totem, a cozinha vê na tela e a TV da loja mostra o cardápio e as promoções.',
    art: (
      <>
        <Row icon={Smartphone} title="Totem de autoatendimento" text="O cliente monta o pedido sozinho" end="senha 42" on />
        <Row icon={ChefHat} title="Monitor da cozinha" text="Cada setor vê só o que é dele" end="4 na fila" />
        <Row icon={Tv} title="Oxe TV" text="Cardápio e vídeos na TV da loja" end="no ar" />
      </>
    ),
  },
  {
    title: 'Cliente que volta',
    text: 'Pontos que viram prêmio, cupons, fiado com limite e avaliação depois da entrega.',
    art: (
      <>
        <Row icon={Trophy} title="Maria juntou 120 pontos" text="Já pode trocar por um prêmio" end="+12" on />
        <Row icon={Gift} title="Entrega grátis" text="Prêmio por 100 pontos" end="Trocar" />
        <Row icon={Sparkles} title="Peça também" text="Bebida e sobremesa sugeridas na sacola" />
      </>
    ),
  },
  {
    title: 'O cardápio com a sua marca',
    text: 'Seu logo, suas cores e o seu link. O pedido é seu e o cliente também.',
    art: (
      <>
        <Row icon={Store} title="Sua loja" text="Aberta agora, entrega em 40 min" on />
        <Row icon={MessageCircle} title="Seu link no Instagram e no WhatsApp" text="O relatório mostra de onde veio cada venda" />
        <Row icon={Check} title="Finalização em 3 passos" text="Lembra o cliente pelo telefone" />
      </>
    ),
  },
];

const MOTION = '(prefers-reduced-motion: reduce)';
/** quem pediu menos movimento no aparelho passa os slides na mão */
const useLessMotion = () =>
  useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(MOTION);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(MOTION).matches,
    () => true,
  );

/** Carrossel ao lado do login (só em tela larga): o que o sistema faz, sem prometer o que não existe. */
export function LoginShowcase() {
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const still = useLessMotion();
  const running = !paused && !hover && !still;

  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => setAt((i) => (i + 1) % SLIDES.length), SLIDE_MS);
    return () => clearTimeout(t);
  }, [at, running]);

  const go = (i: number) => setAt((i + SLIDES.length) % SLIDES.length);
  const control = 'grid size-10 place-items-center rounded-full opacity-70 hover:bg-current/10 hover:opacity-100';

  return (
    <section
      aria-roledescription="carrossel"
      aria-label="O que você encontra aqui"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      className="hidden min-w-0 flex-1 flex-col justify-between gap-8 border-r border-zinc-200 bg-(--bg) p-10 text-(--fg) transition-colors duration-500 motion-reduce:transition-none lg:flex xl:p-14"
      style={TONES[at % TONES.length]}
    >
      <OxeLogo size={88} className="self-start" inverse={at % TONES.length === 0} />
      {/* os slides ficam empilhados: a altura não muda ao passar */}
      <div className="grid">
        {SLIDES.map((s, i) => (
          <div
            key={s.title}
            aria-hidden={i !== at}
            style={TONES[i % TONES.length]}
            className={`col-start-1 row-start-1 mx-auto flex w-full max-w-md flex-col gap-8 transition-opacity duration-500 motion-reduce:transition-none ${i === at ? 'opacity-100' : 'invisible opacity-0'}`}
          >
            <div className="flex min-h-52 flex-col justify-center gap-3" aria-hidden>
              {s.art}
            </div>
            <div>
              <h2 className="text-3xl font-semibold text-balance">{s.title}</h2>
              <p className="mt-3 text-base text-pretty opacity-75">{s.text}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="mx-auto flex w-full max-w-md items-center gap-1">
        {SLIDES.map((s, i) => (
          <button key={s.title} type="button" onClick={() => go(i)} aria-label={s.title} aria-current={i === at} className="group py-4 pr-1.5">
            <span className={`block h-1.5 rounded-full transition-all ${i === at ? 'w-8 bg-current' : 'w-4 bg-current/25 group-hover:bg-current/50'}`} />
          </button>
        ))}
        <span className="ml-auto flex">
          {!still && (
            <button type="button" className={control} onClick={() => setPaused(!paused)} aria-label={paused ? 'Continuar' : 'Pausar'}>
              {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
            </button>
          )}
          <button type="button" className={control} onClick={() => go(at - 1)} aria-label="Anterior">
            <ChevronLeft className="size-5" />
          </button>
          <button type="button" className={control} onClick={() => go(at + 1)} aria-label="Próximo">
            <ChevronRight className="size-5" />
          </button>
        </span>
      </div>
    </section>
  );
}
