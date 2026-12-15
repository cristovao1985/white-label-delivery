'use client';

import { ChevronLeft, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { categoryImage, ItemCard, popularItems, promoItems, topSellers, type MenuItem } from '@/components/catalog/menu-highlights';
import { PizzaSheet } from '@/components/catalog/pizza-sheet';
import { ProductSheet, Stepper } from '@/components/catalog/product-sheet';
import { formatBRL } from '@/lib/api';
import { lineTotal, type CartLine } from '@/lib/cart';
import { brandStyle, type PublicMenu, type PublicProduct } from '@/lib/catalog';
import { DeviceBlocked, DeviceUnauthorized, kioskMenu, kioskOrder, type KioskInfo } from '@/lib/kitchen';
import { formatPhone } from '@/lib/orders';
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
 * depois tudo é apagado para o próximo cliente (nada fica guardado no aparelho).
 */
export function Kiosk({ token, onDisconnected }: { token: string; onDisconnected: () => void }) {
  const [data, setData] = useState<{ device: KioskInfo; menu: PublicMenu } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [phase, setPhase] = useState<Phase>('welcome');
  const [type, setType] = useState<OrderType>('pickup');
  const [lines, setLines] = useState<CartLine[]>([]);
  const [catId, setCatId] = useState('');
  const [selected, setSelected] = useState<PublicProduct | null>(null);
  const [pizza, setPizza] = useState<{ categoryId: string; flavorId?: string } | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ id: string; number: number; totalCents: number; qr: string } | null>(null);
  const [toast, setToast] = useState('');
  const [askCancel, setAskCancel] = useState(false);
  const [idle, setIdle] = useState<number | null>(null);
  const [doneLeft, setDoneLeft] = useState(DONE_S);
  // hora do último toque (o toque que começa o pedido já atualiza)
  const lastTouch = useRef(0);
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

  // cardápio atualizado (preço, esgotado, loja aberta) e conferência de desconexão, na tela inicial
  useEffect(() => {
    if (phase !== 'welcome') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carrega o cardápio ao voltar para o início
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [phase, load]);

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
  // seções no topo da lista: Promoções e Mais pedidos (só com produto e se a loja mostra no cardápio)
  const sections = useMemo(() => {
    if (!menu) return [];
    const list: { id: string; name: string; items: MenuItem[] }[] = [];
    const promos = menu.branding.showPromos !== false ? promoItems(categories) : [];
    const popular = menu.branding.showPopular !== false ? popularItems(categories, menu.popular, 12) : [];
    if (promos.length) list.push({ id: '__promos', name: '🏷️ Promoções', items: promos });
    if (popular.length) list.push({ id: '__popular', name: '🔥 Mais pedidos', items: popular });
    return [...list, ...categories.map((c) => ({ id: c.id, name: c.name, items: c.products.map((p) => ({ p, c })) }))];
  }, [menu, categories]);
  const current = sections.find((s) => s.id === catId) ?? sections[0];
  const currentCategory = categories.find((c) => c.id === current?.id);
  const groupsById = useMemo(() => new Map((menu?.optionGroups ?? []).map((g) => [g.id, g])), [menu]);
  const count = lines.reduce((n, l) => n + (l.soldByWeight ? 1 : l.quantity), 0);
  const subtotal = lines.reduce((n, l) => n + lineTotal(l), 0);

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
      setResult({ ...r, qr });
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
    <div style={brandStyle(branding)} className="min-h-screen select-none bg-zinc-50 text-zinc-900" onContextMenu={(e) => e.preventDefault()}>
      {/* início */}
      {phase === 'welcome' && (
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
        <main className="flex min-h-screen flex-col items-center justify-center gap-10 p-8">
          <h1 className="text-5xl font-bold">Onde você vai comer?</h1>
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
                className="flex flex-col items-center gap-4 rounded-3xl bg-white p-10 shadow-lg ring-2 ring-zinc-200 hover:ring-brand active:scale-[0.98]"
              >
                <span className="flex h-32 w-32 items-center justify-center rounded-full bg-brand text-brand-contrast">
                  <Icon aria-hidden className="h-16 w-16" strokeWidth={1.75} />
                </span>
                <span className="text-4xl font-bold">{label}</span>
              </button>
            ))}
          </div>
          <BackButton onClick={reset}>Voltar</BackButton>
        </main>
      )}

      {/* cardápio */}
      {phase === 'menu' && (
        <div className="flex h-screen flex-col">
          <header className="flex items-center gap-4 border-b border-zinc-200 bg-white px-6 py-4">
            {branding.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={branding.logoUrl} alt="" className="h-14 w-14 rounded-xl object-contain" />
            )}
            <div className="flex-1">
              <p className="text-2xl font-bold">{branding.displayName}</p>
              <p className="text-lg text-zinc-500">{typeLabel}</p>
            </div>
            <button type="button" onClick={() => setAskCancel(true)} className="rounded-2xl px-6 py-4 text-xl font-semibold text-red-600 ring-2 ring-red-200 hover:bg-red-50">
              Cancelar pedido
            </button>
          </header>
          <div className="flex min-h-0 flex-1">
            <nav className="w-64 shrink-0 overflow-y-auto border-r border-zinc-200 bg-white p-3" aria-label="Categorias">
              {sections.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCatId(c.id)}
                  className={`mb-2 block w-full rounded-2xl px-4 py-5 text-left text-xl font-semibold ${c.id === current?.id ? 'bg-brand text-brand-contrast' : 'hover:bg-zinc-100'} ${c.id.startsWith('__') && !sections[i + 1]?.id.startsWith('__') ? 'mb-4' : ''}`}
                >
                  {c.name}
                </button>
              ))}
            </nav>
            <main className="min-h-0 flex-1 overflow-y-auto p-6 pb-40">
              {current && (
                <>
                  <h2 className="mb-1 text-3xl font-bold">{current.name}</h2>
                  {currentCategory?.description && <p className="mb-4 text-lg text-zinc-500">{currentCategory.description}</p>}
                  <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-5">
                    {current.items.map((i) => (
                      <ItemCard key={`${i.c.id}-${i.p.id}`} item={i} onOpen={open} className="w-full" top={top.has(i.p.id)} large />
                    ))}
                  </div>
                </>
              )}
            </main>
          </div>
          {lines.length > 0 && (
            <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white p-4 shadow-[0_-8px_24px_rgba(0,0,0,0.08)]">
              <button
                type="button"
                onClick={() => setPhase('cart')}
                className="mx-auto flex w-full max-w-4xl items-center justify-between rounded-2xl bg-brand px-8 py-6 text-2xl font-bold text-brand-contrast"
              >
                <span>
                  Ver meu pedido · {count} {count === 1 ? 'item' : 'itens'}
                </span>
                <span>{formatBRL(subtotal)}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* revisar e finalizar */}
      {phase === 'cart' && (
        <main className="mx-auto flex min-h-screen max-w-4xl flex-col gap-6 p-8">
          <div className="flex items-center gap-4">
            <BackButton onClick={() => setPhase('menu')}>Adicionar mais itens</BackButton>
            <h1 className="flex-1 text-right text-4xl font-bold">Seu pedido</h1>
          </div>
          <p className="text-xl text-zinc-500">{typeLabel}</p>

          <ul className="divide-y divide-zinc-200 rounded-3xl bg-white ring-1 ring-zinc-200">
            {lines.map((l) => (
              <li key={l.key} className="flex items-center gap-4 p-5">
                {lineImage(l) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={lineImage(l)!} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
                ) : (
                  <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-3xl font-bold text-brand">{l.name[0]}</span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xl font-semibold">{l.name}</p>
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
                <div className="flex flex-col items-end gap-2">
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

          <section className="grid gap-4 rounded-3xl bg-white p-6 ring-1 ring-zinc-200 sm:grid-cols-2">
            <label className="flex flex-col gap-2 text-lg font-medium">
              Seu nome (para chamar no balcão)
              <input
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 80))}
                autoComplete="off"
                className="rounded-2xl border-2 border-zinc-300 px-5 py-4 text-2xl outline-none focus:border-brand"
                placeholder="Ex.: Maria"
              />
            </label>
            <label className="flex flex-col gap-2 text-lg font-medium">
              <span>
                WhatsApp <span className="font-normal text-zinc-500">(opcional)</span>
              </span>
              <input
                value={formatPhone(phone) || phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))}
                inputMode="tel"
                autoComplete="off"
                className="rounded-2xl border-2 border-zinc-300 px-5 py-4 text-2xl outline-none focus:border-brand"
                placeholder="(00) 00000-0000"
              />
              <span className="text-sm font-normal text-zinc-500">Para juntar pontos no cartão fidelidade.</span>
            </label>
          </section>

          {error && <p className="rounded-2xl bg-red-50 px-5 py-4 text-lg text-red-700">{error}</p>}

          <div className="mt-auto flex flex-col gap-3">
            <div className="flex items-center justify-between text-3xl font-bold">
              <span>Total</span>
              <span>{formatBRL(subtotal)}</span>
            </div>
            <button
              type="button"
              disabled={placing || !lines.length || name.trim().length < 2 || (phone.length > 0 && phone.length < 10)}
              onClick={finish}
              className="rounded-3xl bg-brand px-8 py-7 text-3xl font-bold text-brand-contrast shadow-lg disabled:opacity-40"
            >
              {placing ? 'Enviando…' : 'Finalizar pedido'}
            </button>
            <p className="text-center text-lg text-zinc-500">Você paga no caixa ao retirar a senha.</p>
          </div>
        </main>
      )}

      {/* senha */}
      {phase === 'done' && result && (
        <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-8 text-center">
          <p className="text-3xl font-semibold text-emerald-700">Pedido recebido!</p>
          <p className="text-2xl text-zinc-600">Sua senha</p>
          <p className="rounded-3xl bg-brand px-14 py-6 text-9xl font-black text-brand-contrast shadow-xl">#{result.number}</p>
          <p className="text-3xl font-bold">Pague {formatBRL(result.totalCents)} no caixa</p>
          <div className="mt-2 flex items-center gap-6 rounded-3xl bg-white p-6 text-left ring-1 ring-zinc-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={result.qr} alt="QR Code para acompanhar o pedido" className="h-48 w-48" />
            <p className="max-w-xs text-xl text-zinc-700">
              <strong className="block text-2xl text-zinc-900">Acompanhe no celular</strong>
              Aponte a câmera para o QR Code e veja quando o seu pedido estiver pronto.
            </p>
          </div>
          <button type="button" onClick={reset} className="mt-4 rounded-2xl bg-zinc-900 px-10 py-5 text-2xl font-semibold text-white">
            Novo pedido ({doneLeft})
          </button>
        </main>
      )}

      {selected && (
        <ProductSheet
          product={selected}
          groups={selected.optionGroupIds.map((id) => groupsById.get(id)).filter((g): g is NonNullable<typeof g> => !!g)}
          canOrder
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
              onClose={() => setPizza(null)}
              onAdd={add}
            />
          );
        })()}

      {toast && (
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
