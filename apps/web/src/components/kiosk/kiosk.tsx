'use client';

import { ChevronDown, ChevronLeft, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { categoryImage, ItemCard, popularItems, promoItems, topSellers, type MenuItem } from '@/components/catalog/menu-highlights';
import { PizzaSheet } from '@/components/catalog/pizza-sheet';
import { ProductSheet, Stepper } from '@/components/catalog/product-sheet';
import { PointsBanner } from '@/components/catalog/points';
import { useMoreBelow } from '@/components/kiosk/kiosk-sheet';
import { TouchField } from '@/components/kiosk/touch-keyboard';
import { slideItems, WelcomeSlides } from '@/components/kiosk/welcome-slides';
import { formatBRL } from '@/lib/api';
import { pts, rewardPointsByProduct } from '@/lib/points';
import { lineTotal, type CartLine } from '@/lib/cart';
import { clearDraft, loadDraft, saveDraft, touchDraft } from '@/lib/kiosk-draft';
import { brandStyle, type PublicMenu, type PublicProduct } from '@/lib/catalog';
import { DeviceBlocked, DeviceUnauthorized, kioskMenu, kioskOrder, type KioskInfo } from '@/lib/kitchen';
import { qtyLabel } from '@/lib/weight';

type Phase = 'welcome' | 'type' | 'menu' | 'cart' | 'done';
type OrderType = 'pickup' | 'dine_in';

/** sem toque por este tempo, pergunta "Ainda está aí?" */
const IDLE_MS = 60_000;
/** tempo para responder antes de apagar tudo */
const IDLE_ANSWER_S = 15;
/** tela da senha: volta ao início sozinha */
const DONE_S = 30;

/** Botão de voltar do totem (mesmo visual em todas as telas). */
function BackButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2 rounded-2xl bg-white py-4 pl-4 pr-6 text-xl font-semibold text-zinc-800 shadow-sm ring-2 ring-zinc-200 hover:ring-zinc-300 active:scale-[0.98]"
    >
      <ChevronLeft aria-hidden className="h-7 w-7" strokeWidth={2.25} />
      {children}
    </button>
  );
}

/** nome para ordenar e comparar: sem emoji na frente, acento ou maiúscula */
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^[^a-z0-9]+/i, '')
    .toLowerCase();
/** categoria que a própria loja criou para promoção (0) ou mais pedidos (1) também sobe; o resto (2) vai de A a Z */
const rank = (name: string) => (/^(promo|oferta)/.test(plain(name)) ? 0 : /^(os |as )?mais (pedid|vendid)/.test(plain(name)) ? 1 : 2);

/** Lista de categorias: rola sozinha, sem nada por cima, e avisa quando há mais embaixo. */
function CategoryRail({ sections, currentId, onPick }: { sections: { id: string; name: string }[]; currentId?: string; onPick: (id: string) => void }) {
  const { ref, more, down } = useMoreBelow();
  const nav = useRef<HTMLElement>(null);
  // ao voltar do resumo ou recarregar, a categoria aberta aparece na lista
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    // a largura acompanha o maior nome, sem tomar o lugar dos produtos
    <nav ref={nav} className="relative flex w-max min-w-28 max-w-[38vw] shrink-0 flex-col border-r border-zinc-200 bg-white sm:min-w-48 sm:max-w-[min(26rem,36vw)] short:min-w-32! short:max-w-[32vw]!" aria-label="Categorias">
      <div ref={ref} className="min-h-0 flex-1 overflow-y-auto p-1.5 sm:p-3">
        <div>
        {sections.map((c, i) => (
          <button
            key={c.id}
            type="button"
            aria-current={c.id === currentId ? 'true' : undefined}
            onClick={() => onPick(c.id)}
            className={`mb-1 block w-full hyphens-auto break-words rounded-xl px-2 py-3.5 text-left text-[13px] font-semibold leading-tight sm:mb-2 sm:rounded-2xl sm:px-4 sm:py-5 sm:text-xl short:mb-0.5! short:py-2.5! short:text-sm! ${c.id === currentId ? 'bg-brand text-brand-contrast' : 'hover:bg-zinc-100'} ${c.id.startsWith('__') && !sections[i + 1]?.id.startsWith('__') ? 'mb-3! sm:mb-4!' : ''}`}
          >
            {c.name}
          </button>
        ))}
        </div>
      </div>
      {more && (
        <button
          type="button"
          data-more
          onClick={down}
          className="flex shrink-0 items-center justify-center gap-1 border-t border-zinc-200 bg-zinc-100 px-1 py-3 text-xs font-semibold text-zinc-700 sm:py-4 sm:text-lg short:py-1.5! short:text-xs!"
        >
          <ChevronDown aria-hidden className="h-4 w-4 shrink-0 sm:h-6 sm:w-6" strokeWidth={2.25} />
          <span>
            Ver mais<span className="hidden sm:inline"> categorias</span>
          </span>
        </button>
      )}
    </nav>
  );
}

const signature = (l: Omit<CartLine, 'key'>) => JSON.stringify([l.productId, l.pizza ?? null, l.options.map((o) => [o.optionId, o.quantity]), l.notes.trim()]);

/** Mantém a tela ligada (tablet do totem). */
function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
    if (!wl) return;
    let s: Sentinel | null = null;
    const ask = () => {
      if (document.visibilityState === 'visible') wl.request('screen').then((x) => (s = x)).catch(() => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      document.removeEventListener('visibilitychange', ask);
      s?.release().catch(() => {});
    };
  }, []);
}

/**
 * Totem de autoatendimento: o cliente escolhe comer aqui ou levar, monta o pedido no cardápio da
 * loja, informa o nome e paga no caixa. No fim aparece a senha e o QR para acompanhar no celular;
 * depois tudo é apagado para o próximo cliente. Se a página recarregar no meio, o pedido continua (lib/kiosk-draft).
 */
export function Kiosk({ token, onDisconnected }: { token: string; onDisconnected: () => void }) {
  const [data, setData] = useState<{ device: KioskInfo; menu: PublicMenu } | null>(null);
  const [loadError, setLoadError] = useState('');
  // pedido que estava aberto quando a página recarregou
  const [draft] = useState(() => loadDraft(IDLE_MS + IDLE_ANSWER_S * 1000));
  const [phase, setPhase] = useState<Phase>(draft?.phase ?? 'welcome');
  const [type, setType] = useState<OrderType>(draft?.type ?? 'pickup');
  const [lines, setLines] = useState<CartLine[]>(draft?.lines ?? []);
  const [catId, setCatId] = useState(draft?.catId ?? '');
  const [selected, setSelected] = useState<PublicProduct | null>(null);
  const [pizza, setPizza] = useState<{ categoryId: string; flavorId?: string } | null>(null);
  const [name, setName] = useState(draft?.name ?? '');
  const [phone, setPhone] = useState(draft?.phone ?? '');
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ id: string; number: number; totalCents: number; qr: string; points?: number } | null>(draft?.result ?? null);
  const [toast, setToast] = useState('');
  const [askCancel, setAskCancel] = useState(false);
  const [idle, setIdle] = useState<number | null>(null);
  const [doneLeft, setDoneLeft] = useState(DONE_S);
  const { ref: cartRef, more: cartMore, down: cartDown } = useMoreBelow();
  // hora do último toque (o toque que começa o pedido já atualiza)
  const lastTouch = useRef(draft?.touchedAt ?? 0);
  useWakeLock();

  const load = useCallback(async () => {
    try {
      setData(await kioskMenu(token));
      setLoadError('');
    } catch (e) {
      if (e instanceof DeviceUnauthorized) onDisconnected();
      else {
        // bloqueado pela plataforma: tira o cardápio da tela (volta sozinho ao liberar)
        if (e instanceof DeviceBlocked) setData(null);
        setLoadError((e as Error).message);
      }
    }
  }, [token, onDisconnected]);

  useEffect(() => {
    if (phase === 'welcome') clearDraft();
    else saveDraft({ phase, type, lines, name, phone, catId, result });
  }, [phase, type, lines, name, phone, catId, result]);

  // cardápio atualizado (preço, esgotado, loja aberta) e conferência de desconexão, na tela inicial;
  // também quando a página recarregou no meio de um pedido (aí ainda não há cardápio na tela)
  const hasMenu = !!data;
  useEffect(() => {
    if (phase !== 'welcome' && hasMenu) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carrega o cardápio ao voltar para o início
    load();
    const t = setInterval(load, hasMenu ? 60_000 : 5_000);
    return () => clearInterval(t);
  }, [phase, hasMenu, load]);

  /** apaga tudo do cliente e volta para o início */
  const reset = useCallback(() => {
    setLines([]);
    setName('');
    setPhone('');
    setSelected(null);
    setPizza(null);
    setResult(null);
    setError('');
    setAskCancel(false);
    setIdle(null);
    setCatId('');
    setPhase('welcome');
  }, []);

  // cliente sumiu no meio do pedido: pergunta e, sem resposta, apaga tudo
  useEffect(() => {
    const touch = () => {
      lastTouch.current = Date.now();
      touchDraft(lastTouch.current);
    };
    window.addEventListener('pointerdown', touch);
    window.addEventListener('keydown', touch);
    const t = setInterval(() => {
      if (phase === 'welcome' || phase === 'done') return;
      const quiet = Date.now() - lastTouch.current;
      if (quiet < IDLE_MS) return setIdle(null);
      const left = IDLE_ANSWER_S - Math.floor((quiet - IDLE_MS) / 1000);
      if (left <= 0) reset();
      else setIdle(left);
    }, 1000);
    return () => {
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      clearInterval(t);
    };
  }, [phase, reset]);

  // tela da senha: volta ao início sozinha
  useEffect(() => {
    if (phase !== 'done') return;
    const started = Date.now();
    const t = setInterval(() => {
      const left = DONE_S - Math.floor((Date.now() - started) / 1000);
      if (left <= 0) reset();
      else setDoneLeft(left);
    }, 1000);
    return () => clearInterval(t);
  }, [phase, reset]);

  const menu = data?.menu;
  const categories = useMemo(
    () => (menu?.categories ?? []).map((c) => ({ ...c, products: c.products.filter((p) => p.isAvailable) })).filter((c) => c.products.length),
    [menu],
  );
  const top = useMemo(() => topSellers(menu?.popular), [menu]);
  const slides = useMemo(() => (menu ? slideItems(menu) : []), [menu]);
  // Promoções e Mais pedidos primeiro (só com produto e se a loja mostra no cardápio); as demais de A a Z
  const sections = useMemo(() => {
    if (!menu) return [];
    const list: { id: string; name: string; items: MenuItem[] }[] = [];
    const promos = menu.branding.showPromos !== false ? promoItems(categories) : [];
    const popular = menu.branding.showPopular !== false ? popularItems(categories, menu.popular, 12) : [];
    if (promos.length) list.push({ id: '__promos', name: '🏷️ Promoções', items: promos });
    if (popular.length) list.push({ id: '__popular', name: '🔥 Mais pedidos', items: popular });
    const own = [...categories].sort((a, b) => rank(a.name) - rank(b.name) || plain(a.name).localeCompare(plain(b.name), 'pt-BR', { numeric: true }));
    return [...list, ...own.map((c) => ({ id: c.id, name: c.name, items: c.products.map((p) => ({ p, c })) }))];
  }, [menu, categories]);
  const current = sections.find((s) => s.id === catId) ?? sections[0];
  const currentCategory = categories.find((c) => c.id === current?.id);
  const groupsById = useMemo(() => new Map((menu?.optionGroups ?? []).map((g) => [g.id, g])), [menu]);
  const rewardPoints = useMemo(() => rewardPointsByProduct(menu?.points), [menu]);
  const count = lines.reduce((n, l) => n + (l.soldByWeight ? 1 : l.quantity), 0);
  const subtotal = lines.reduce((n, l) => n + lineTotal(l), 0);
  // só o que o pedido rende: o saldo não aparece no totem (tela em local público)
  const willEarn = menu?.points ? Math.floor((subtotal * menu.points.pointsPerReal) / 100) : 0;

  /** foto do item no resumo: a do produto; na pizza, a do primeiro sabor com foto (ou a da categoria) */
  function lineImage(l: CartLine) {
    if (l.imageUrl) return l.imageUrl;
    const cat = menu?.categories.find((c) => (l.pizza ? c.id === l.pizza.categoryId : c.products.some((p) => p.id === l.productId)));
    if (!cat) return null;
    if (l.pizza) {
      const flavor = l.pizza.flavorIds.map((id) => cat.products.find((p) => p.id === id)).find((p) => p?.imageUrl);
      if (flavor?.imageUrl) return flavor.imageUrl;
    }
    return categoryImage(cat);
  }

  function add(line: Omit<CartLine, 'key'>) {
    setLines((cur) => {
      const sig = signature(line);
      const same = cur.find((l) => signature(l) === sig);
      return same ? cur.map((l) => (l === same ? { ...l, quantity: l.quantity + line.quantity } : l)) : [...cur, { ...line, key: crypto.randomUUID() }];
    });
    setSelected(null);
    setPizza(null);
    setToast(`${qtyLabel(line.quantity, line.soldByWeight)} ${line.name} no pedido`);
    setTimeout(() => setToast(''), 1800);
  }

  function open(i: MenuItem) {
    if (i.c.kind === 'pizza') setPizza({ categoryId: i.c.id, flavorId: i.p.id });
    else setSelected(i.p);
  }

  function start() {
    if (!menu) return;
    lastTouch.current = Date.now();
    touchDraft(lastTouch.current);
    const both = menu.store.acceptsDineIn && menu.store.acceptsPickup;
    if (both) return setPhase('type');
    setType(menu.store.acceptsDineIn ? 'dine_in' : 'pickup');
    setPhase('menu');
  }

  async function finish() {
    if (!data) return;
    setPlacing(true);
    setError('');
    try {
      const digits = phone.replace(/\D/g, '');
      const r = await kioskOrder(token, {
        type,
        customer: { name: name.trim(), ...(digits ? { phone: digits } : {}) },
        items: lines.map((l) => ({
          ...(l.pizza ? { pizza: l.pizza } : { productId: l.productId }),
          quantity: l.quantity,
          ...(l.notes.trim() ? { notes: l.notes.trim() } : {}),
          options: l.options.map((o) => ({ optionId: o.optionId, quantity: o.quantity })),
        })),
        expectedTotalCents: subtotal,
      });
      const url = `${window.location.origin}/c/${data.device.tenant}/pedido/${r.id}`;
      const qr = await QRCode.toDataURL(url, { margin: 1, width: 360 });
      setResult({ ...r, qr, points: digits ? willEarn : 0 });
      setDoneLeft(DONE_S);
      setLines([]);
      setName('');
      setPhone('');
      setPhase('done');
    } catch (e) {
      if (e instanceof DeviceUnauthorized) return onDisconnected();
      setError((e as Error).message);
      load();
    } finally {
      setPlacing(false);
    }
  }

  if (!data || !menu) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-zinc-950 p-6 text-center text-zinc-300">
        <p className="text-xl">{loadError || 'Carregando o cardápio…'}</p>
      </main>
    );
  }

  const { branding, store } = menu;
  const open_ = store.isOpenNow && !store.isPaused;
  const typeLabel = type === 'dine_in' ? 'Comer aqui' : 'Para levar';

  return (
    <div data-kiosk style={brandStyle(branding)} className="min-h-screen select-none bg-zinc-50 text-zinc-900" onContextMenu={(e) => e.preventDefault()}>
      {/* início */}
      {/* início com os produtos passando (loja aberta e com fotos) */}
      {phase === 'welcome' && open_ && slides.length > 0 && <WelcomeSlides menu={menu} items={slides} onStart={start} />}

      {phase === 'welcome' && !(open_ && slides.length > 0) && (
        <button
          type="button"
          onClick={open_ ? start : undefined}
          className="relative flex min-h-screen w-full flex-col items-center justify-center gap-8 overflow-hidden bg-zinc-900 p-8 text-center text-white"
        >
          {branding.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={branding.coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
          )}
          <span className="relative flex flex-col items-center gap-6">
            {branding.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={branding.logoUrl} alt="" className="h-36 w-36 rounded-3xl bg-white object-contain p-2 shadow-xl" />
            )}
            <span className="text-5xl font-black drop-shadow">{branding.displayName}</span>
            {open_ ? (
              <span className="animate-pulse rounded-full bg-brand px-12 py-6 text-4xl font-bold text-brand-contrast shadow-2xl">Toque para fazer seu pedido</span>
            ) : (
              <span className="rounded-2xl bg-black/60 px-8 py-5 text-3xl font-semibold">Estamos fechados no momento</span>
            )}
            <span className="text-xl text-white/80">Pagamento no caixa</span>
          </span>
        </button>
      )}

      {/* comer aqui ou levar */}
      {phase === 'type' && (
        <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-5 sm:gap-10 sm:p-8 short:gap-4! short:p-3!">
          <h1 className="text-center text-3xl font-bold sm:text-5xl short:text-2xl!">Onde você vai comer?</h1>
          <div className="grid w-full max-w-3xl gap-6 sm:grid-cols-2">
            {(
              [
                ['dine_in', UtensilsCrossed, 'Comer aqui'],
                ['pickup', ShoppingBag, 'Para levar'],
              ] as const
            ).map(([t, Icon, label]) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setType(t);
                  setPhase('menu');
                }}
                className="flex flex-col items-center gap-4 rounded-3xl bg-white p-6 shadow-lg sm:p-10 short:gap-2! short:p-4! ring-2 ring-zinc-200 hover:ring-brand active:scale-[0.98]"
              >
                <span className="flex h-24 w-24 items-center sm:h-32 sm:w-32 short:h-16! short:w-16! justify-center rounded-full bg-brand text-brand-contrast">
                  <Icon aria-hidden className="h-12 w-12 sm:h-16 sm:w-16 short:h-8! short:w-8!" strokeWidth={1.75} />
                </span>
                <span className="text-2xl font-bold sm:text-4xl short:text-xl!">{label}</span>
              </button>
            ))}
          </div>
          <BackButton onClick={reset}>Voltar</BackButton>
        </main>
      )}

      {/* cardápio */}
      {phase === 'menu' && (
        <div className="flex h-dvh flex-col">
          <header className="flex items-center gap-3 border-b border-zinc-200 bg-white px-3 py-2.5 sm:gap-4 sm:px-6 sm:py-4 short:py-1.5!">
            {branding.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={branding.logoUrl} alt="" className="h-10 w-10 rounded-xl object-contain sm:h-14 sm:w-14 short:h-8! short:w-8!" />
            )}
            <div className="min-w-0 flex-1 short:flex short:items-baseline short:gap-3">
              <p className="truncate text-lg font-bold sm:text-2xl short:text-lg!">{branding.displayName}</p>
              <p className="text-sm text-zinc-500 sm:text-lg short:shrink-0 short:text-sm!">{typeLabel}</p>
            </div>
            <button type="button" onClick={() => setAskCancel(true)} className="shrink-0 rounded-2xl px-4 py-3 text-base font-semibold text-red-600 ring-2 ring-red-200 hover:bg-red-50 sm:px-6 sm:py-4 sm:text-xl short:px-4! short:py-2! short:text-sm!">
              Cancelar<span className="hidden sm:inline"> pedido</span>
            </button>
          </header>
          <div className="flex min-h-0 flex-1">
            <CategoryRail sections={sections} currentId={current?.id} onPick={setCatId} />
            {/* key: trocar de categoria começa do alto da lista */}
            <main key={current?.id} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3 sm:p-6 short:p-3!">
              {current && (
                <>
                  {menu.points && current === sections[0] && <PointsBanner rules={menu.points} kiosk />}
                  <h2 className="mb-1 break-words text-xl font-bold sm:text-3xl short:text-lg!">{current.name}</h2>
                  {currentCategory?.description && <p className="mb-4 text-sm text-zinc-500 sm:text-lg">{currentCategory.description}</p>}
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:mt-4 sm:grid-cols-[repeat(auto-fill,minmax(min(200px,calc(50%_-_0.625rem)),1fr))] sm:gap-5 short:mt-2! short:grid-cols-[repeat(auto-fill,minmax(130px,1fr))]! short:gap-2.5!">
                    {current.items.map((i) => (
                      <ItemCard key={`${i.c.id}-${i.p.id}`} item={i} onOpen={open} className="w-full" top={top.has(i.p.id)} large rewardPoints={rewardPoints.get(i.p.id)} />
                    ))}
                  </div>
                </>
              )}
            </main>
          </div>
          {lines.length > 0 && (
            // no fluxo da página, não por cima: a lista de categorias e os produtos terminam acima dele
            <div className="z-10 shrink-0 border-t border-zinc-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] sm:p-4 sm:pb-[max(1rem,env(safe-area-inset-bottom))] short:pt-1.5! short:pb-[max(0.375rem,env(safe-area-inset-bottom))]!">
              <button
                type="button"
                onClick={() => setPhase('cart')}
                className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 rounded-2xl bg-brand px-5 py-4 text-left text-lg font-bold text-brand-contrast sm:px-8 sm:py-6 sm:text-2xl short:py-2.5! short:text-base!"
              >
                <span>
                  Ver meu pedido · {count} {count === 1 ? 'item' : 'itens'}
                </span>
                <span className="shrink-0">{formatBRL(subtotal)}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* revisar e finalizar */}
      {phase === 'cart' && (
        <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-4 p-4 sm:gap-6 sm:p-8 landscape:fixed landscape:inset-0 landscape:min-h-0 landscape:max-w-none landscape:flex-row landscape:gap-5 landscape:p-5 short:gap-3! short:p-2.5!">
          <div className="flex min-h-0 min-w-0 flex-col gap-4 landscape:flex-1 short:gap-2!">
          <div className="flex shrink-0 flex-wrap items-center gap-4">
            <BackButton onClick={() => setPhase('menu')}>Adicionar mais itens</BackButton>
            <h1 className="flex-1 whitespace-nowrap text-2xl font-bold sm:text-right sm:text-4xl short:text-xl!">Seu pedido</h1>
          </div>
          <p className="shrink-0 text-xl text-zinc-500 short:hidden">{typeLabel}</p>

          <div ref={cartRef} data-cart className="landscape:min-h-0 landscape:overflow-y-auto landscape:rounded-3xl landscape:ring-1 landscape:ring-zinc-200">
          <ul className="divide-y divide-zinc-200 rounded-3xl bg-white ring-1 ring-zinc-200 landscape:ring-0">
            {lines.map((l) => (
              <li key={l.key} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:flex-nowrap sm:p-5">
                {lineImage(l) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={lineImage(l)!} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover sm:h-20 sm:w-20" />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 sm:h-20 sm:w-20 items-center justify-center rounded-xl bg-brand/10 text-3xl font-bold text-brand">{l.name[0]}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="break-words text-lg font-semibold sm:text-xl">{l.name}</p>
                  {l.flavorNames?.map((n) => (
                    <p key={n} className="text-zinc-500">
                      {n}
                    </p>
                  ))}
                  {l.options.map((o) => (
                    <p key={o.optionId} className="text-zinc-500">
                      {o.quantity > 1 ? `${o.quantity}x ` : ''}
                      {o.name}
                    </p>
                  ))}
                  {l.notes && <p className="text-amber-700">Obs.: {l.notes}</p>}
                </div>
                <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:flex-col sm:items-end">
                  <span className="text-xl font-semibold">{formatBRL(lineTotal(l))}</span>
                  <div className="origin-right scale-125">
                    <Stepper
                      value={l.quantity}
                      label={`Quantidade de ${l.name}`}
                      display={l.soldByWeight ? (v) => qtyLabel(v, true) : undefined}
                      onChange={(v) => setLines((cur) => (v <= 0 ? cur.filter((x) => x.key !== l.key) : cur.map((x) => (x.key === l.key ? { ...x, quantity: v } : x))))}
                    />
                  </div>
                </div>
              </li>
            ))}
            {!lines.length && <li className="p-8 text-center text-xl text-zinc-500">Seu pedido está vazio.</li>}
          </ul>
          </div>
          {cartMore && (
            <button type="button" data-more onClick={cartDown} className="hidden shrink-0 items-center justify-center gap-2 rounded-2xl bg-zinc-900 py-3 text-lg font-semibold text-white landscape:flex short:py-1.5! short:text-sm!">
              <ChevronDown aria-hidden className="h-5 w-5" strokeWidth={2.25} />
              Ver mais itens
            </button>
          )}
          </div>

          <div className="flex flex-1 flex-col gap-4 sm:gap-6 landscape:w-[42%] landscape:max-w-xl landscape:flex-none landscape:overflow-y-auto landscape:gap-4 short:gap-2!">
          <section className="grid gap-4 rounded-3xl bg-white p-4 ring-1 ring-zinc-200 sm:grid-cols-2 sm:p-6 landscape:grid-cols-1 landscape:p-5 short:gap-1.5! short:p-3!">
            <div className="flex flex-col gap-2 text-lg font-medium short:gap-1! short:text-sm!">
              Seu nome (para chamar no balcão)
              <TouchField kind="name" label="Seu nome (para chamar no balcão)" value={name} onChange={setName} max={80} placeholder="Ex.: Maria" className="rounded-2xl border-2 border-zinc-300 px-4 py-3 text-xl sm:px-5 sm:py-4 sm:text-2xl short:py-1.5! short:text-base!" />
            </div>
            <div className="flex flex-col gap-2 text-lg font-medium short:gap-1! short:text-sm!">
              <span>
                WhatsApp <span className="font-normal text-zinc-500">(opcional)</span>
              </span>
              <TouchField kind="phone" label="Seu WhatsApp com DDD (opcional)" value={phone} onChange={setPhone} max={11} placeholder="(00) 00000-0000" className="rounded-2xl border-2 border-zinc-300 px-4 py-3 text-xl sm:px-5 sm:py-4 sm:text-2xl short:py-1.5! short:text-base!" />
              <span className="text-sm font-normal text-zinc-500 short:text-xs!">{menu.points ? (willEarn > 0 ? `Informe para ganhar ${pts(willEarn)} com este pedido.` : 'Para juntar pontos e trocar por prêmios.') : menu.loyalty ? 'Para juntar selos no cartão fidelidade.' : 'Para a loja falar com você sobre o pedido.'}</span>
            </div>
          </section>

          {error && <p className="rounded-2xl bg-red-50 px-5 py-4 text-lg text-red-700">{error}</p>}

          <div className="mt-auto flex flex-col gap-3 short:gap-1.5!">
            <div className="flex items-center justify-between text-3xl font-bold short:text-xl!">
              <span>Total</span>
              <span>{formatBRL(subtotal)}</span>
            </div>
            <button
              type="button"
              disabled={placing || !lines.length || name.trim().length < 2 || (phone.length > 0 && phone.length < 10)}
              onClick={finish}
              className="rounded-3xl bg-brand px-6 py-5 text-2xl font-bold text-brand-contrast shadow-lg sm:px-8 sm:py-7 sm:text-3xl landscape:py-5 short:rounded-2xl! short:py-2.5! short:text-xl! disabled:opacity-40"
            >
              {placing ? 'Enviando…' : 'Finalizar pedido'}
            </button>
            <p className="text-center text-lg text-zinc-500 short:text-xs!">Você paga no caixa ao retirar a senha.</p>
          </div>
          </div>
        </main>
      )}

      {/* senha */}
      {phase === 'done' && result && (
        <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-4 text-center sm:gap-6 sm:p-8 landscape:fixed landscape:inset-0 landscape:min-h-0 landscape:flex-row landscape:gap-[4vw] landscape:p-5 short:p-3!">
          <div className="flex min-w-0 flex-col items-center gap-3 sm:gap-6 landscape:flex-1 landscape:gap-[3vh]">
          <p className="text-3xl font-semibold text-emerald-700 short:text-xl!">Pedido recebido!</p>
          <p className="text-2xl text-zinc-600 short:text-base!">Sua senha</p>
          <p className="rounded-3xl bg-brand px-8 py-5 text-7xl font-black sm:px-14 sm:py-6 sm:text-9xl short:px-8! short:py-3! short:text-6xl! text-brand-contrast shadow-xl">#{result.number}</p>
          <p className="text-3xl font-bold short:text-xl!">Pague {formatBRL(result.totalCents)} no caixa</p>
          {!!result.points && <p className="text-xl text-zinc-600 short:text-sm!">Você ganha {pts(result.points)} quando o pedido for concluído.</p>}
          </div>
          <div className="flex flex-col items-center gap-4 sm:gap-6 landscape:flex-1 landscape:gap-[3vh]">
          <div className="flex flex-col items-center gap-3 rounded-3xl bg-white p-4 text-center ring-1 ring-zinc-200 sm:flex-row sm:gap-6 sm:p-6 sm:text-left landscape:flex-col landscape:text-center short:gap-2! short:p-3!">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={result.qr} alt="QR Code para acompanhar o pedido" className="h-48 w-48 landscape:h-[min(40vh,18rem)] landscape:w-auto" />
            <p className="max-w-xs text-xl text-zinc-700 short:text-sm!">
              <strong className="block text-2xl text-zinc-900 short:text-base!">Acompanhe no celular</strong>
              Aponte a câmera para o QR Code e veja quando o seu pedido estiver pronto.
            </p>
          </div>
          <button type="button" onClick={reset} className="rounded-2xl bg-zinc-900 px-10 py-5 text-2xl font-semibold text-white landscape:py-4 short:py-2! short:text-lg!">
            Novo pedido ({doneLeft})
          </button>
          </div>
        </main>
      )}

      {selected && (
        <ProductSheet
          product={selected}
          rewardPoints={rewardPoints.get(selected.id)}
          rewardHint="peça ao atendente no caixa"
          groups={selected.optionGroupIds.map((id) => groupsById.get(id)).filter((g): g is NonNullable<typeof g> => !!g)}
          canOrder
          kiosk
          onClose={() => setSelected(null)}
          onAdd={add}
        />
      )}

      {pizza &&
        (() => {
          const cat = menu.categories.find((x) => x.id === pizza.categoryId);
          if (!cat) return null;
          return (
            <PizzaSheet
              category={{ ...cat, sizes: cat.sizes ?? [] }}
              groups={menu.optionGroups}
              pricing={store.pizzaPricing}
              initialFlavorId={pizza.flavorId}
              canOrder
              kiosk
              onClose={() => setPizza(null)}
              onAdd={add}
            />
          );
        })()}

      {toast && phase === 'menu' && (
        <div role="status" className="fixed inset-x-0 top-6 z-[60] mx-auto w-fit rounded-full bg-zinc-900 px-6 py-3 text-xl text-white shadow-lg">
          {toast}
        </div>
      )}

      {askCancel && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-6">
          <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center">
            <p className="text-3xl font-bold">Cancelar o pedido?</p>
            <p className="mt-2 text-lg text-zinc-500">Os itens escolhidos serão apagados.</p>
            <div className="mt-6 grid grid-cols-2 gap-4">
              <button type="button" onClick={() => setAskCancel(false)} className="rounded-2xl px-6 py-5 text-xl font-semibold ring-2 ring-zinc-300">
                Continuar
              </button>
              <button type="button" onClick={reset} className="rounded-2xl bg-red-600 px-6 py-5 text-xl font-semibold text-white">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {idle !== null && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-6">
          <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center">
            <p className="text-4xl font-bold">Ainda está aí?</p>
            <p className="mt-3 text-xl text-zinc-500">O pedido será apagado em {idle} s.</p>
            <button
              type="button"
              onClick={() => {
                lastTouch.current = Date.now();
                setIdle(null);
              }}
              className="mt-6 w-full rounded-2xl bg-brand px-6 py-5 text-2xl font-bold text-brand-contrast"
            >
              Sim, continuar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
