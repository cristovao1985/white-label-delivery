'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, CreditCard, LayoutGrid, Search, TicketPercent, X } from 'lucide-react';
import { Motorbike, Clock, MapPin, MessageCircle, Phone, ShoppingBag } from '@/components/icons';
import { Sheet } from './sheet';
import { rememberSource } from '@/lib/order-source';
import { CategoryGrid, FlavorCard, ItemCard, ItemsRow, optionsAddPrice, popularItems, priceLabel, promoItems, topSellers, type MenuItem } from './menu-highlights';
import { formatBRL } from '@/lib/api';
import { formatPhone } from '@/lib/orders';
import { fold, hasWords } from '@/lib/text';
import { useCart } from '@/lib/cart';
import { qtyLabel } from '@/lib/weight';
import type { PublicMenu, PublicProduct } from '@/lib/catalog';
import { PAYMENT_LABELS, paymentsSummary, storePayments } from '@/lib/payments';
import { CartSheet } from './cart-sheet';
import { PizzaSheet } from './pizza-sheet';
import { isOnlySize, sizedLabels } from '@/lib/sized';
import { countStoreVisit } from '@/lib/visits';
import { phoneDigits as onlyDigits, whatsappLink } from '@/lib/whatsapp';
import { AppBackLink } from './app-back-link';
import { HowToOrder } from './how-to-order';
import { ProductSheet } from './product-sheet';
import { LoyaltyBanner } from './loyalty';
import { PointsBanner } from './points';
import { pts, rewardPointsByProduct } from '@/lib/points';
import { ActiveOrderBanner, MyOrdersButton, MyOrdersSheet } from './my-orders';
import { myOrders, REORDER_PARAM, repriceLines, type MyOrder } from '@/lib/my-orders';
import { outLabel, saleDaysLabel } from '@/lib/sale-days';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function Storefront({ menu, tenantKey, base }: { menu: PublicMenu; tenantKey: string; base: string }) {
  const { branding, store, categories, optionGroups } = menu;
  const cart = useCart(tenantKey, store.slug);
  const [selected, setSelected] = useState<PublicProduct | null>(null);
  const [pizza, setPizza] = useState<{ categoryId: string; sizeId?: string; flavorId?: string } | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');
  const [infoOpen, setInfoOpen] = useState(false);
  /** categoria em que o cliente está rolando ('' = topo) */
  const [activeCat, setActiveCat] = useState('');
  const navRef = useRef<HTMLElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const catKey = categories.map((c) => c.id).join(',');
  /** formato escolhido pela loja: categorias em grade (padrão) ou lista; com uma categoria só, a grade seria um toque à toa */
  const grid = branding.menuLayout === 'grid' && categories.length > 1;
  /** o que está na tela: início, uma categoria (grade) ou todas as promoções */
  const [view, setView] = useState<{ kind: 'home' } | { kind: 'category'; id: string } | { kind: 'promos' }>({ kind: 'home' });
  const promos = useMemo(() => promoItems(categories), [categories]);
  const top = useMemo(() => topSellers(menu.popular), [menu.popular]);
  /** produto que é prêmio → quantos pontos custa (o mais barato) */
  const rewardPoints = useMemo(() => rewardPointsByProduct(menu.points), [menu.points]);
  const popular = useMemo(() => popularItems(categories, menu.popular), [categories, menu.popular]);

  // abrir categoria ou promoções entra no histórico: o voltar do celular volta para o início, sem sair do cardápio
  const go = (next: { kind: 'category'; id: string } | { kind: 'promos' }) => {
    window.history.pushState({ dwlView: next }, '');
    setView(next);
    setSearch('');
    requestAnimationFrame(() => document.getElementById('cardapio')?.scrollIntoView({ block: 'start' }));
  };
  // trocar de categoria pelo seletor: substitui no histórico (o voltar continua levando para a grade)
  const switchCategory = (id: string) => {
    const next = { kind: 'category' as const, id };
    window.history.replaceState({ dwlView: next }, '');
    setView(next);
    requestAnimationFrame(() => document.getElementById('cardapio')?.scrollIntoView({ block: 'start' }));
  };
  useEffect(() => {
    const onPop = (e: PopStateEvent) => setView((e.state as { dwlView?: typeof view } | null)?.dwlView ?? { kind: 'home' });
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const reorder = (order: MyOrder) => {
    const { lines, dropped } = repriceLines(order.lines, menu);
    const hadItems = cart.count > 0;
    lines.forEach((l) => cart.add(l));
    setOrdersOpen(false);
    if (lines.length) setCartOpen(true);
    const msg = !lines.length
      ? 'Os itens desse pedido não estão disponíveis hoje'
      : dropped.length
        ? `Indisponível hoje: ${dropped.join(', ')}`
        : hadItems
          ? 'Itens somados aos que já estavam na sacola'
          : `${lines.reduce((n, l) => n + (l.soldByWeight ? 1 : l.quantity), 0)} item(ns) na sacola, com os preços de hoje`;
    setToast(msg);
    setTimeout(() => setToast(''), dropped.length || !lines.length || hadItems ? 4500 : 2500);
  };

  // "Peça de novo" na tela inicial do app (?repetir={pedido}): uma vez só, por isso sai do endereço
  const repeatFromLink = useEffectEvent(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get(REORDER_PARAM);
    if (!id) return;
    url.searchParams.delete(REORDER_PARAM);
    window.history.replaceState(window.history.state, '', url);
    const order = myOrders.find(tenantKey, id);
    if (!order?.lines?.length) return;
    if (canOrder) return reorder(order);
    setToast('A loja está fechada agora. Você pode repetir o pedido quando ela abrir.');
    setTimeout(() => setToast(''), 4500);
  });
  useEffect(() => {
    const t = setTimeout(() => repeatFromLink(), 0);
    return () => clearTimeout(t);
  }, []);

  // veio de um link marcado (?origem=instagram): guarda para o pedido
  useEffect(() => rememberSource(tenantKey), [tenantKey]);
  useEffect(() => countStoreVisit(tenantKey, store.slug), [tenantKey, store.slug]);

  // marca a categoria visível e mantém o botão dela à vista na faixa
  useEffect(() => {
    const ids = catKey.split(',').filter(Boolean);
    const onScroll = () => {
      const navBottom = navRef.current?.getBoundingClientRect().bottom ?? 0;
      let current = '';
      for (const id of ids) {
        const el = document.getElementById(`cat-${id}`);
        if (el && el.getBoundingClientRect().top - navBottom <= 24) current = id;
      }
      setActiveCat((prev) => (prev === current ? prev : current));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [catKey]);
  useEffect(() => {
    const box = chipsRef.current;
    const chip = box?.querySelector<HTMLElement>(`[data-cat="${activeCat || 'todos'}"]`);
    if (box && chip) box.scrollTo({ left: chip.offsetLeft - 16, behavior: 'smooth' });
  }, [activeCat]);

  const groupsById = useMemo(() => new Map(optionGroups.map((g) => [g.id, g])), [optionGroups]);
  // fechada, mas aceita agendamento: dá para montar a sacola e agendar
  const canOrder = store.isOpenNow || !!store.acceptsScheduled;
  // produto aberto pelo "Peça também": depois de adicionar, volta para a sacola
  const [backToCart, setBackToCart] = useState(false);

  const term = fold(search.trim());
  // na busca, o nome vale mais que os ingredientes: 0 = começa com, 1 = tem no nome, 2 = só na descrição
  const rank = (p: PublicProduct) => (fold(p.name).startsWith(term) ? 0 : hasWords(p.name, term) ? 1 : 2);
  const visible = term
    ? categories
        .map((c) => ({ ...c, products: c.products.filter((p) => hasWords(`${p.name} ${p.description ?? ''}`, term)).sort((a, b) => rank(a) - rank(b)) }))
        .filter((c) => c.products.length)
        .sort((a, b) => rank(a.products[0]) - rank(b.products[0]))
    : categories;
  const foundCount = term ? visible.reduce((n, c) => n + c.products.length, 0) : 0;

  const modes = [store.acceptsDelivery && 'Entrega', store.acceptsPickup && 'Retirada', store.acceptsDineIn && 'Consumo no local'].filter(Boolean);
  // dia da semana no fuso da loja (igual no servidor e no navegador)
  const todayShort = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: store.timezone }).format(new Date());
  const today = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(todayShort);
  const hoursToday = store.openingHours.filter((h) => h.weekday === today);
  const phoneDigits = onlyDigits(store.phone);
  const storeWhatsapp = whatsappLink(store.phone);

  const openItem = (i: MenuItem) => (i.c.kind === 'pizza' ? setPizza({ categoryId: i.c.id, flavorId: i.p.id }) : setSelected(i.p));
  // a seção de uma categoria (produtos ou tamanhos e sabores): lista, busca e tela da categoria
  const renderCategory = (c: (typeof categories)[number]) => (
        <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-28 pb-6">
          <h2 className="pb-1 pt-4 text-lg font-semibold">{c.name}</h2>
          {!term && c.description && <p className="pb-2 text-sm text-zinc-500">{c.description}</p>}
          {/* só muda o tamanho: a linha de baixo já traz a foto e o preço de cada um */}
          {!term && c.kind === 'pizza' && (c.sizes?.length ?? 0) > 0 && !isOnlySize(c) && (
            <div className={`mb-3 grid gap-2 sm:grid-cols-3 ${c.sizes!.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}>
              {c.sizes!.map((sz) => {
                const from = Math.min(...c.products.map((p) => p.sizePrices?.[sz.id]).filter((x): x is number => x !== undefined));
                if (!Number.isFinite(from)) return null;
                return (
                  <button
                    key={sz.id}
                    onClick={() => setPizza({ categoryId: c.id, sizeId: sz.id })}
                    className="rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-zinc-200 transition hover:ring-brand"
                  >
                    <span className="block font-semibold">
                      {sizedLabels(c).item} {sz.name}
                    </span>
                    <span className="block text-xs text-zinc-500">
                      {[sz.slices ? `${sz.slices} fatias` : '', sizedLabels(c).mixes ? sizedLabels(c).count(sz.maxFlavors) : ''].filter(Boolean).join(' · ')}
                    </span>
                    <span className="mt-1 block text-sm">
                      <span className="text-zinc-500">a partir de </span>
                      <span className="whitespace-nowrap font-semibold">{formatBRL(from)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {c.kind === 'pizza' && !isOnlySize(c) && (
            <ul className="grid gap-3 sm:grid-cols-2">
              {c.products.map((p) => (
                <li key={p.id}>
                  <FlavorCard item={{ p, c }} onOpen={openItem} top={top.has(p.id)} />
                </li>
              ))}
            </ul>
          )}
          {/* só muda o tamanho (açaí): aqui é a única lista de preços, então mostra todos */}
          {c.kind === 'pizza' && isOnlySize(c) && (
            <ul className="divide-y divide-zinc-100 rounded-2xl bg-white shadow-sm ring-1 ring-zinc-200">
              {c.products.map((p) => (
                <li key={p.id}>
                  <button
                    onClick={() => setPizza({ categoryId: c.id, flavorId: p.id })}
                    disabled={!p.isAvailable}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50 disabled:opacity-50"
                  >
                    {p.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{p.name}</span>
                      {p.description && <span className="block truncate text-sm text-zinc-500">{p.description}</span>}
                      {(!p.isAvailable || p.offToday) && <span className={`text-xs font-medium ${p.offToday ? 'text-amber-700' : 'text-red-600'}`}>{outLabel(p)}</span>}
                    </span>
                    <span className="shrink-0 text-right text-xs text-zinc-600">
                      {(c.sizes ?? [])
                        .filter((sz) => p.sizePrices?.[sz.id] !== undefined)
                        .map((sz) => (
                          <span key={sz.id} className="block">
                            <span className="text-zinc-400">{sz.name}</span>{' '}
                            {p.sizeRegularPrices?.[sz.id] !== undefined && (
                              <span className="text-zinc-400 line-through">{formatBRL(p.sizeRegularPrices[sz.id])}</span>
                            )}{' '}
                            <span className={p.sizeRegularPrices?.[sz.id] !== undefined ? 'font-semibold text-emerald-700' : ''}>{formatBRL(p.sizePrices![sz.id])}</span>
                          </span>
                        ))}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {c.kind !== 'pizza' && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {c.products.map((p) => (
              <li key={p.id}>
                <button
                  onClick={() => setSelected(p)}
                  className={`relative flex h-full w-full gap-3 rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-zinc-200 transition hover:ring-brand ${p.isAvailable ? '' : 'opacity-60'}`}
                >
                  {(p.badge || top.has(p.id)) && (
                    <span className="absolute -top-2 right-3 z-[1] flex gap-1">
                      {top.has(p.id) && !/mais (vendido|pedido)/i.test(p.badge ?? '') && (
                        <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-zinc-900 shadow-sm">🔥 Mais pedido</span>
                      )}
                      {p.badge && (
                        <span className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-brand-contrast shadow-sm">{p.badge}</span>
                      )}
                    </span>
                  )}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{p.name}</span>
                    {p.description && <span className="mt-0.5 line-clamp-2 text-sm text-zinc-500">{p.description}</span>}
                    <span className="mt-auto pt-2 text-sm">
                      {!p.isAvailable ? (
                        <span className={`font-medium ${p.offToday ? 'text-amber-700' : 'text-red-600'}`}>{outLabel(p)}</span>
                      ) : p.promoPriceCents != null ? (
                        <>
                          <span className="font-semibold text-emerald-700">{formatBRL(p.promoPriceCents)}</span>{' '}
                          <span className="text-zinc-400 line-through">{formatBRL(p.priceCents)}</span>
                          {p.soldByWeight && <span className="text-zinc-500"> / 100 g</span>}
                        </>
                      ) : (
                        <span className="font-semibold">
                          {optionsAddPrice(p) && p.fromCents !== 0 && <span className="font-normal text-zinc-500">a partir de </span>}
                          {priceLabel(p, p.fromCents ?? p.priceCents)}
                          {p.soldByWeight && <span className="font-normal text-zinc-500"> / 100 g</span>}
                        </span>
                      )}
                    </span>
                    {p.isAvailable && p.offToday && <span className="mt-0.5 text-xs font-medium text-amber-700">{saleDaysLabel(p.saleDays)}</span>}
                    {p.isAvailable && rewardPoints.has(p.id) && <span className="mt-0.5 text-xs font-medium text-zinc-600">ou troque por {pts(rewardPoints.get(p.id)!)}</span>}
                  </div>
                  {p.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.imageUrl} alt="" loading="lazy" className="h-24 w-24 shrink-0 rounded-xl object-cover" />
                  )}
                </button>
              </li>
            ))}
          </ul>
          )}
        </section>
  );

  // o que aparece no meio da página
  const viewCategory = view.kind === 'category' ? categories.find((c) => c.id === view.id) : undefined;
  const backBar = (label: string) => (
    <div className="flex items-center gap-2 pb-1 pt-4">
      <button type="button" onClick={() => history.back()} className="flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-sm font-medium ring-1 ring-zinc-200 hover:ring-zinc-400">
        <ChevronLeft aria-hidden className="h-4 w-4" /> Voltar
      </button>
      <h2 className="min-w-0 truncate text-lg font-semibold">{label}</h2>
    </div>
  );
  const content = term ? (
    <>
      {foundCount > 0 && (
        <p role="status" className="pt-3 text-sm text-zinc-600">
          {foundCount === 1 ? '1 resultado' : `${foundCount} resultados`} para <strong className="text-zinc-900">{search.trim()}</strong>
        </p>
      )}
      {visible.map(renderCategory)}
    </>
  ) : view.kind === 'promos' ? (
    <>
      {backBar('Promoções')}
      <ul className="grid grid-cols-2 gap-3 pb-6 sm:grid-cols-3">
        {promos.map((i) => (
          <li key={`${i.c.id}-${i.p.id}`}>
            <ItemCard item={i} onOpen={openItem} className="h-full w-full" top={top.has(i.p.id)} rewardPoints={rewardPoints.get(i.p.id)} />
          </li>
        ))}
      </ul>
    </>
  ) : viewCategory ? (
    <>
      {renderCategory(viewCategory)}
    </>
  ) : (
    <>
      {branding.showPromos !== false && <ItemsRow rewardPoints={rewardPoints} title="Promoções" items={promos.slice(0, 12)} onOpen={openItem} top={top} onSeeAll={promos.length > 2 ? () => go({ kind: 'promos' }) : undefined} />}
      {branding.showPopular !== false && <ItemsRow rewardPoints={rewardPoints} title="Mais pedidos" items={popular} onOpen={openItem} top={top} />}
      {grid ? <CategoryGrid categories={categories} onOpen={(c) => go({ kind: 'category', id: c.id })} /> : visible.map(renderCategory)}
    </>
  );

  return (
    <>
      <header className="relative">
        <AppBackLink base={base} className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10" />
        <MyOrdersButton
          tenantKey={tenantKey}
          onOpen={() => setOrdersOpen(true)}
          className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10"
        />
        {/* capa (ou faixa na cor da marca) com a logo e o nome em cima, no canto */}
        <div className="mx-auto max-w-3xl sm:px-4 sm:pt-4">
          <div className="relative overflow-hidden sm:rounded-3xl sm:shadow-sm">
            {branding.coverUrl ? (
              <div
                role="img"
                aria-label={`Capa de ${branding.displayName}`}
                className="aspect-[2/1] max-h-80 w-full bg-brand-secondary bg-cover bg-center sm:aspect-[3/1]"
                style={{ backgroundImage: `url(${branding.coverUrl})` }}
              />
            ) : (
              <div className="h-28 bg-brand-secondary sm:h-32" />
            )}
            <div className="absolute bottom-3 left-3 flex max-w-[85%] items-center gap-2 rounded-full bg-white/95 py-1 pl-1 pr-4 shadow-md backdrop-blur">
              {branding.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={branding.logoUrl} alt="" className="h-10 w-10 shrink-0 rounded-full bg-white object-contain" />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand text-lg font-bold text-brand-contrast">
                  {branding.displayName[0]}
                </span>
              )}
              <span className="min-w-0 leading-tight">
                <h1 className="truncate text-sm font-semibold">{branding.displayName}</h1>
                {/* abaixo do nome: a frase da loja; sem frase, o nome da unidade quando é curto (o completo fica em Informações) */}
                {branding.tagline ? (
                  <span className="line-clamp-2 text-[11px] text-zinc-500">{branding.tagline}</span>
                ) : store.name && store.name !== branding.displayName && store.name.length <= 24 && (
                  <span className="block truncate text-[11px] text-zinc-500">{store.name}</span>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="mx-auto max-w-3xl px-4">
          {/* o essencial em uma faixa: aberto?, quanto demora, horário de hoje */}
          <div className="mt-3 grid grid-cols-3 divide-x divide-zinc-200 rounded-2xl bg-white py-2.5 shadow-sm ring-1 ring-zinc-200">
            <InfoCell
              icon={<span className={`h-2.5 w-2.5 rounded-full ${store.isOpenNow ? 'bg-emerald-500' : store.isPaused ? 'bg-amber-500' : 'bg-zinc-400'}`} />}
              title={store.isOpenNow ? 'Aberto' : store.isPaused ? 'Pausado' : 'Fechado'}
              sub="agora"
              tone={store.isOpenNow ? 'text-emerald-700' : 'text-zinc-700'}
            />
            {store.acceptsDelivery ? (
              <InfoCell icon={<Motorbike aria-hidden strokeWidth={1.75} className="h-4 w-4 text-brand" />} title={`${store.deliveryTimeMin}–${store.deliveryTimeMax} min`} sub="entrega" />
            ) : store.acceptsPickup ? (
              <InfoCell icon={<ShoppingBag aria-hidden strokeWidth={1.75} className="h-4 w-4 text-brand" />} title={`${store.pickupTimeMin}–${store.pickupTimeMax} min`} sub="retirada" />
            ) : (
              <InfoCell icon={<ShoppingBag aria-hidden strokeWidth={1.75} className="h-4 w-4 text-brand" />} title={modes[0] || '—'} sub="atendimento" />
            )}
            <InfoCell
              icon={<Clock aria-hidden strokeWidth={1.75} className="h-4 w-4 text-brand" />}
              title={hoursToday.length ? `${hoursToday[0].opensAt}–${hoursToday[hoursToday.length - 1].closesAt}` : 'Fechado'}
              sub="hoje"
            />
          </div>
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="mt-2 flex w-full items-center gap-1.5 px-1 text-left text-xs text-zinc-500 hover:text-zinc-800"
          >
            <MapPin aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              {store.street}, {store.number} · {store.neighborhood}
            </span>
            <span className="shrink-0 font-medium text-brand">Informações ›</span>
          </button>
          {/* antes de montar o pedido: dá para pagar aqui com o que eu tenho? */}
          <button type="button" onClick={() => setInfoOpen(true)} className="mt-1.5 flex w-full items-start gap-1.5 px-1 text-left text-xs text-zinc-500 hover:text-zinc-800">
            <CreditCard aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0">Aceita {paymentsSummary(store)}</span>
          </button>
          {!store.isOpenNow && (
            <div className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {store.isPaused ? 'A loja pausou os pedidos por alguns instantes.' : 'A loja está fechada agora.'}{' '}
              {store.acceptsScheduled ? 'Você pode agendar seu pedido para quando ela estiver aberta.' : 'Você pode ver o cardápio, mas não dá para finalizar pedidos.'}{' '}
              {store.openingHours.length > 0 && (
                <button type="button" onClick={() => setInfoOpen(true)} className="font-medium underline">
                  Ver horários
                </button>
              )}
            </div>
          )}
          {canOrder && visible.length > 0 && cart.count === 0 && <HowToOrder tenantKey={tenantKey} delivery={store.acceptsDelivery} whatsapp={storeWhatsapp} />}
          {menu.loyalty && <LoyaltyBanner rules={menu.loyalty} />}
          {menu.points && <PointsBanner rules={menu.points} />}
        </div>
      </header>

      {/* busca larga e categorias em botões; a categoria em que o cliente está fica marcada */}
      <nav ref={navRef} className="sticky top-0 z-20 mt-3 border-b border-zinc-200 bg-zinc-50/95 backdrop-blur">
        <div className="mx-auto max-w-3xl px-4 pb-2 pt-2.5">
          <label className="flex items-center gap-2 rounded-xl bg-white px-3.5 py-3 shadow-sm ring-1 ring-zinc-400 focus-within:ring-2 focus-within:ring-brand">
            <Search aria-hidden strokeWidth={2.25} className="h-5 w-5 shrink-0 text-brand" />
            <input
              type="search"
              placeholder="O que você procura?"
              aria-label="Buscar no cardápio"
              value={search}
              onChange={(e) => {
                // primeira letra: a busca sobe para o alto, e os resultados ficam à vista acima do teclado
                const top = navRef.current?.getBoundingClientRect().top ?? 0;
                if (!search && e.target.value && top > 0) window.scrollTo({ top: top + window.scrollY });
                setSearch(e.target.value);
              }}
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-zinc-600 [&::-webkit-search-cancel-button]:hidden"
            />
            {search && (
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.parentElement?.querySelector('input')?.focus();
                  setSearch('');
                }}
                className="-my-2 -mr-2 flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100"
              >
                <X aria-hidden className="h-4 w-4" />
                Limpar
              </button>
            )}
          </label>
          {/* grade: dentro da categoria, um seletor para trocar sem voltar (no início, a própria grade já mostra as categorias) */}
          {!term && grid && viewCategory && (
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => history.back()}
                aria-label="Voltar para as categorias"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-zinc-200 hover:ring-zinc-400"
              >
                <ChevronLeft aria-hidden className="h-5 w-5" />
              </button>
              <label className="relative flex min-w-0 flex-1 items-center">
                <span className="sr-only">Categoria</span>
                <LayoutGrid aria-hidden strokeWidth={1.75} className="pointer-events-none absolute left-3 h-4 w-4 text-brand" />
                <select
                  value={viewCategory.id}
                  onChange={(e) => switchCategory(e.target.value)}
                  className="h-10 w-full appearance-none rounded-xl bg-white pl-9 pr-9 text-sm font-semibold ring-1 ring-zinc-200 focus:outline-none focus:ring-brand"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.products.length})
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden className="pointer-events-none absolute right-3 h-4 w-4 text-zinc-500" />
              </label>
            </div>
          )}
          {!term && !grid && categories.length > 0 && (
            <div ref={chipsRef} className="relative -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
              {[{ id: '', name: 'Todos' }, ...categories].map((c) => {
                const active = grid ? (view.kind === 'category' ? view.id === c.id : !c.id && view.kind === 'home') : activeCat === c.id;
                return (
                  <a
                    key={c.id || 'todos'}
                    data-cat={c.id || 'todos'}
                    href={c.id ? `#cat-${c.id}` : '#cardapio'}
                    onClick={(e) => {
                      if (!grid) return setActiveCat(c.id);
                      // grade: o botão abre a categoria (Todos volta para o início)
                      e.preventDefault();
                      if (c.id) go({ kind: 'category', id: c.id });
                      else if (view.kind !== 'home') history.back();
                    }}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition ${
                      active ? 'bg-brand text-brand-contrast ring-brand' : 'bg-white text-zinc-700 ring-zinc-200 hover:ring-zinc-400'
                    }`}
                  >
                    {!c.id && <LayoutGrid aria-hidden strokeWidth={1.75} className="h-3.5 w-3.5" />}
                    {c.name}
                  </a>
                );
              })}
            </div>
          )}
        </div>
      </nav>

      <main id="cardapio" className="mx-auto max-w-3xl scroll-mt-40 px-4 pb-32 pt-2">
        <ActiveOrderBanner tenantKey={tenantKey} base={base} />
        {/* cupons que a loja divulga: o cliente aplica na finalização do pedido */}
        {(menu.coupons?.length ?? 0) > 0 && (
          <div className="-mx-4 mb-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {menu.coupons!.map((c) => (
              <div key={c.code} className="flex shrink-0 items-center gap-2 rounded-xl border border-dashed border-brand bg-brand/10 px-3 py-2 text-sm">
                <TicketPercent aria-hidden className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>
                  <strong>{c.code}</strong>
                  <span className="text-zinc-600"> · {c.description || c.summary}</span>
                </span>
              </div>
            ))}
          </div>
        )}
        {content}
        {visible.length === 0 && (
          <p className="py-16 text-center text-zinc-500">{term ? 'Não achamos esse item. Tente outra palavra.' : 'O cardápio ainda está sendo montado.'}</p>
        )}
      </main>

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3">
          <button
            onClick={() => setCartOpen(true)}
            className="mx-auto flex w-full max-w-3xl items-center justify-between rounded-2xl bg-brand px-5 py-3 font-medium text-brand-contrast shadow-lg"
          >
            <span className="rounded-md bg-black/15 px-2 py-0.5 text-sm">{cart.count}</span>
            <span className="flex flex-col leading-tight">
              Ver sacola
              <span className="text-xs font-normal opacity-90">para finalizar o pedido</span>
            </span>
            <span>{formatBRL(cart.subtotalCents)}</span>
          </button>
        </div>
      )}

      {infoOpen && (
        <Sheet onClose={() => setInfoOpen(false)} label="Informações da loja">
          <div className="flex flex-col gap-4 p-5 text-sm text-zinc-700">
            <div>
              <h2 className="text-lg font-semibold text-zinc-900">{branding.displayName}</h2>
              {branding.tagline && <p className="italic text-zinc-600">{branding.tagline}</p>}
              {store.name && store.name !== branding.displayName && <p className="text-zinc-500">{store.name}</p>}
            </div>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store.street}, ${store.number}, ${store.neighborhood}, ${store.city} - ${store.state}`)}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-start gap-2 hover:underline"
            >
              <MapPin aria-hidden strokeWidth={1.75} className="mt-0.5 h-4 w-4 shrink-0 text-zinc-700" />
              <span>
                {store.street}, {store.number} · {store.neighborhood}, {store.city}/{store.state}
              </span>
            </a>
            {phoneDigits && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <a href={`tel:${phoneDigits}`} className="flex items-center gap-2 hover:underline">
                  <Phone aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0 text-zinc-700" />
                  {formatPhone(store.phone)}
                </a>
                {storeWhatsapp && (
                  <a href={storeWhatsapp} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 hover:underline">
                    <MessageCircle aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0 text-zinc-700" />
                    WhatsApp
                  </a>
                )}
              </div>
            )}
            <div className="flex flex-col gap-1.5 border-t border-zinc-100 pt-3">
              {store.acceptsDelivery && (
                <span className="flex items-center gap-2">
                  <Motorbike aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                  Entrega em {store.deliveryTimeMin}–{store.deliveryTimeMax} min
                </span>
              )}
              {store.acceptsPickup && (
                <span className="flex items-center gap-2">
                  <ShoppingBag aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                  Retirada em {store.pickupTimeMin}–{store.pickupTimeMax} min
                </span>
              )}
              {store.minOrderCents > 0 && <span>Pedido mínimo {formatBRL(store.minOrderCents)}</span>}
              {modes.length > 0 && <span className="text-zinc-500">{modes.join(' · ')}</span>}
            </div>
            <div className="border-t border-zinc-100 pt-3">
              <h3 className="mb-1.5 flex items-center gap-2 font-medium text-zinc-900">
                <CreditCard aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                Formas de pagamento
              </h3>
              <ul className="flex flex-col gap-1">
                {storePayments(store).map((p) => (
                  <li key={p}>
                    {PAYMENT_LABELS[p]}
                    {p === 'voucher' && !!store.voucherBrands?.length && <span className="text-zinc-500">: {store.voucherBrands.join(', ')}</span>}
                  </li>
                ))}
              </ul>
            </div>
            {store.openingHours.length > 0 && (
              <div className="border-t border-zinc-100 pt-3">
                <h3 className="mb-1.5 flex items-center gap-2 font-medium text-zinc-900">
                  <Clock aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                  Horários
                </h3>
                <ul className="flex flex-col gap-1">
                  {WEEKDAYS.map((d, i) => {
                    const list = store.openingHours.filter((h) => h.weekday === i);
                    return (
                      <li key={d} className={`flex justify-between ${i === today ? 'font-semibold text-zinc-900' : ''}`}>
                        <span>{d}</span>
                        <span>{list.length ? list.map((h) => `${h.opensAt}–${h.closesAt}`).join(', ') : 'Fechado'}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </Sheet>
      )}

      {toast && (
        <div role="status" className="fixed inset-x-0 top-4 z-50 mx-auto w-fit rounded-full bg-zinc-900 px-4 py-2 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}

      {selected && (
        <ProductSheet
          product={selected}
          rewardPoints={rewardPoints.get(selected.id)}
          groups={selected.optionGroupIds.map((id) => groupsById.get(id)).filter((g): g is NonNullable<typeof g> => !!g)}
          canOrder={canOrder}
          onClose={() => {
            setSelected(null);
            if (backToCart) setCartOpen(true);
            setBackToCart(false);
          }}
          onAdd={(line) => {
            cart.add(line);
            setSelected(null);
            if (backToCart) setCartOpen(true);
            setBackToCart(false);
            setToast(`${qtyLabel(line.quantity, line.soldByWeight)} ${line.name} na sacola`);
            setTimeout(() => setToast(''), 2000);
          }}
        />
      )}

      {pizza && (() => {
        const cat = categories.find((x) => x.id === pizza.categoryId);
        if (!cat) return null;
        return (
          <PizzaSheet
            category={{ ...cat, sizes: cat.sizes ?? [] }}
            groups={optionGroups}
            pricing={store.pizzaPricing}
            initialSizeId={pizza.sizeId}
            initialFlavorId={pizza.flavorId}
            canOrder={canOrder}
            onClose={() => setPizza(null)}
            onAdd={(line) => {
              cart.add(line);
              setPizza(null);
              setToast(`${qtyLabel(line.quantity, line.soldByWeight)} ${line.name}${line.flavorNames?.length ? ` (${line.flavorNames.join(', ')})` : ''} na sacola`);
              setTimeout(() => setToast(''), 2000);
            }}
          />
        );
      })()}

      {ordersOpen && (
        <MyOrdersSheet
          tenantKey={tenantKey}
          base={base}
          storeSlug={store.slug}
          canOrder={canOrder}
          onClose={() => setOrdersOpen(false)}
          onReorder={reorder}
        />
      )}

      {cartOpen && (
        <CartSheet
          menu={menu}
          cart={cart}
          tenantKey={tenantKey}
          base={base}
          onClose={() => setCartOpen(false)}
          onOpenProduct={(p) => {
            setCartOpen(false);
            setBackToCart(true);
            setSelected(p);
          }}
        />
      )}
    </>
  );
}

/** Uma coluna da faixa de informações do topo: ícone + valor + legenda. */
function InfoCell({ icon, title, sub, tone = 'text-zinc-900' }: { icon: ReactNode; title: string; sub: string; tone?: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center justify-center px-1 text-center">
      <span className={`flex items-center gap-1.5 text-sm font-semibold ${tone}`}>
        {icon}
        <span className="truncate">{title}</span>
      </span>
      <span className="text-[11px] text-zinc-500">{sub}</span>
    </div>
  );
}
