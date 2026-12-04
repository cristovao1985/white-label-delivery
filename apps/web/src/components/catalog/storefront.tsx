'use client';

import { useMemo, useState } from 'react';
import { TicketPercent } from 'lucide-react';
import { Bike, Clock, MapPin, MessageCircle, Phone, ShoppingBag } from '@/components/icons';
import { formatBRL } from '@/lib/api';
import { formatPhone } from '@/lib/orders';
import { useCart } from '@/lib/cart';
import type { PublicMenu, PublicProduct } from '@/lib/catalog';
import { CartSheet } from './cart-sheet';
import { PizzaSheet } from './pizza-sheet';
import { sizedLabels } from '@/lib/sized';
import { phoneDigits as onlyDigits, whatsappLink } from '@/lib/whatsapp';
import { AppBackLink } from './app-back-link';
import { ProductSheet } from './product-sheet';
import { LoyaltyBanner } from './loyalty';
import { ActiveOrderBanner, MyOrdersButton, MyOrdersSheet } from './my-orders';
import { repriceLines } from '@/lib/my-orders';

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

  const groupsById = useMemo(() => new Map(optionGroups.map((g) => [g.id, g])), [optionGroups]);
  // fechada, mas aceita agendamento: dá para montar a sacola e agendar
  const canOrder = store.isOpenNow || !!store.acceptsScheduled;
  // produto aberto pelo "Peça também": depois de adicionar, volta para a sacola
  const [backToCart, setBackToCart] = useState(false);

  const term = search.trim().toLowerCase();
  const visible = term
    ? categories
        .map((c) => ({
          ...c,
          products: c.products.filter((p) => `${p.name} ${p.description ?? ''}`.toLowerCase().includes(term)),
        }))
        .filter((c) => c.products.length)
    : categories;

  const modes = [store.acceptsDelivery && 'Entrega', store.acceptsPickup && 'Retirada', store.acceptsDineIn && 'Consumo no local'].filter(Boolean);
  // dia da semana no fuso da loja (igual no servidor e no navegador)
  const todayShort = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: store.timezone }).format(new Date());
  const today = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(todayShort);
  const hoursToday = store.openingHours.filter((h) => h.weekday === today);
  const phoneDigits = onlyDigits(store.phone);
  const storeWhatsapp = whatsappLink(store.phone);

  return (
    <>
      <header className="relative">
        <AppBackLink base={base} className="absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10" />
        <MyOrdersButton
          tenantKey={tenantKey}
          onOpen={() => setOrdersOpen(true)}
          className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10"
        />
        {/* com capa: arte grande (2:1 no celular, 3:1 no computador), sem cortar demais; sem capa: faixa na cor da marca */}
        {branding.coverUrl ? (
          <div className="mx-auto max-w-3xl sm:px-4 sm:pt-4">
            <div
              role="img"
              aria-label={`Capa de ${branding.displayName}`}
              className="aspect-[2/1] max-h-80 w-full bg-brand-secondary bg-cover bg-center sm:aspect-[3/1] sm:rounded-3xl sm:shadow-sm"
              style={{ backgroundImage: `url(${branding.coverUrl})` }}
            />
          </div>
        ) : (
          <div className="h-28 bg-brand-secondary sm:h-36" />
        )}
        <div className="mx-auto max-w-3xl px-4">
          <div className={`flex items-end gap-4 ${branding.coverUrl ? '-mt-12 sm:ml-4' : '-mt-10'}`}>
            {branding.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={branding.logoUrl} alt="" className="h-24 w-24 rounded-3xl border-4 border-white bg-white object-contain shadow-md" />
            ) : (
              <div className="flex h-24 w-24 items-center justify-center rounded-3xl border-4 border-white bg-brand text-4xl font-bold text-brand-contrast shadow-md">
                {branding.displayName[0]}
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{branding.displayName}</h1>
            <span className="text-zinc-400">·</span>
            <span className="text-zinc-600">{store.name}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${store.isOpenNow ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-200 text-zinc-700'}`}
            >
              {store.isOpenNow ? 'Aberto agora' : store.isPaused ? 'Pausado' : 'Fechado'}
            </span>
          </div>
          {/* endereço e telefone logo abaixo do nome da loja */}
          <div className="mt-2 flex flex-col gap-1.5 text-sm text-zinc-700">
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
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <a href={`tel:${phoneDigits}`} className="flex items-center gap-2 hover:underline">
                  <Phone aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0 text-zinc-700" />
                  {formatPhone(store.phone)}
                </a>
                {storeWhatsapp && (
                <a
                  href={storeWhatsapp}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 text-zinc-600 hover:underline"
                >
                  <MessageCircle aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0 text-zinc-700" />
                  WhatsApp
                </a>
                )}
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-zinc-200 pt-3 text-sm text-zinc-700">
            {store.acceptsDelivery && (
              <span className="flex items-center gap-1.5">
                <Bike aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                Entrega {store.deliveryTimeMin}–{store.deliveryTimeMax} min
              </span>
            )}
            {store.acceptsPickup && (
              <span className="flex items-center gap-1.5">
                <ShoppingBag aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
                Retirada {store.pickupTimeMin}–{store.pickupTimeMax} min
              </span>
            )}
            {store.minOrderCents > 0 && <span>Pedido mínimo {formatBRL(store.minOrderCents)}</span>}
            <span className="flex items-center gap-1.5 text-zinc-500">
              <Clock aria-hidden strokeWidth={1.75} className="h-4 w-4 text-zinc-700" />
              Hoje: {hoursToday.length ? hoursToday.map((h) => `${h.opensAt}–${h.closesAt}`).join(', ') : 'fechado'}
            </span>
          </div>
          {!store.isOpenNow && (
            <div className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {store.isPaused ? 'A loja pausou os pedidos por alguns instantes.' : 'A loja está fechada agora.'}{' '}
              {store.acceptsScheduled ? 'Você pode agendar seu pedido para quando ela estiver aberta.' : 'Você pode ver o cardápio, mas não dá para finalizar pedidos.'}
              {store.openingHours.length > 0 && (
                <span className="mt-1 block text-amber-800/80">
                  Horários:{' '}
                  {WEEKDAYS.map((d, i) => {
                    const s = store.openingHours.filter((h) => h.weekday === i);
                    return s.length ? `${d} ${s.map((h) => `${h.opensAt}–${h.closesAt}`).join(', ')}` : null;
                  })
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </div>
          )}
          {menu.loyalty && <LoyaltyBanner rules={menu.loyalty} />}
          {modes.length > 0 && <p className="mt-2 text-xs text-zinc-400">{modes.join(' · ')}</p>}
        </div>
      </header>

      <nav className="sticky top-0 z-20 mt-4 border-b border-zinc-200 bg-zinc-50/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-2 overflow-x-auto px-4 py-2">
          <input
            type="search"
            placeholder="Buscar no cardápio"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-40 shrink-0 rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand"
          />
          {!term &&
            categories.map((c) => (
              <a key={c.id} href={`#cat-${c.id}`} className="shrink-0 rounded-full px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-200">
                {c.name}
              </a>
            ))}
        </div>
      </nav>

      <main className="mx-auto max-w-3xl px-4 pb-32 pt-4">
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
        {visible.map((c) => (
          <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-16 pb-6">
            <h2 className="pb-1 pt-4 text-lg font-semibold">{c.name}</h2>
            {c.description && <p className="pb-2 text-sm text-zinc-500">{c.description}</p>}
            {c.kind === 'pizza' && (c.sizes?.length ?? 0) > 0 && (
              <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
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
                        <span className="font-semibold">{formatBRL(from)}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {c.kind === 'pizza' && (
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
                        <img src={p.imageUrl} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{p.name}</span>
                        {p.description && <span className="block truncate text-sm text-zinc-500">{p.description}</span>}
                        {!p.isAvailable && <span className="text-xs font-medium text-red-600">Esgotado</span>}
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
                    {p.badge && (
                      <span className="absolute -top-2 right-3 z-[1] rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-brand-contrast shadow-sm">
                        {p.badge}
                      </span>
                    )}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium">{p.name}</span>
                      {p.description && <span className="mt-0.5 line-clamp-2 text-sm text-zinc-500">{p.description}</span>}
                      <span className="mt-auto pt-2 text-sm">
                        {!p.isAvailable ? (
                          <span className="font-medium text-red-600">Esgotado</span>
                        ) : p.promoPriceCents != null ? (
                          <>
                            <span className="font-semibold text-emerald-700">{formatBRL(p.promoPriceCents)}</span>{' '}
                            <span className="text-zinc-400 line-through">{formatBRL(p.priceCents)}</span>
                          </>
                        ) : (
                          <span className="font-semibold">
                            {p.optionGroupIds.length > 0 && <span className="font-normal text-zinc-500">a partir de </span>}
                            {formatBRL(p.priceCents)}
                          </span>
                        )}
                      </span>
                    </div>
                    {p.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt="" className="h-24 w-24 shrink-0 rounded-xl object-cover" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
            )}
          </section>
        ))}
        {visible.length === 0 && (
          <p className="py-16 text-center text-zinc-500">{term ? 'Nada encontrado.' : 'O cardápio ainda está sendo montado.'}</p>
        )}
      </main>

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3">
          <button
            onClick={() => setCartOpen(true)}
            className="mx-auto flex w-full max-w-3xl items-center justify-between rounded-2xl bg-brand px-5 py-4 font-medium text-brand-contrast shadow-lg"
          >
            <span className="rounded-md bg-black/15 px-2 py-0.5 text-sm">{cart.count}</span>
            <span>Ver sacola</span>
            <span>{formatBRL(cart.subtotalCents)}</span>
          </button>
        </div>
      )}

      {toast && (
        <div role="status" className="fixed inset-x-0 top-4 z-50 mx-auto w-fit rounded-full bg-zinc-900 px-4 py-2 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}

      {selected && (
        <ProductSheet
          product={selected}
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
            setToast(`${line.quantity}x ${line.name} na sacola`);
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
              setToast(`${line.quantity}x ${line.name} na sacola`);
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
          onReorder={(order) => {
            const { lines, dropped } = repriceLines(order.lines, menu);
            lines.forEach((l) => cart.add(l));
            setOrdersOpen(false);
            if (lines.length) setCartOpen(true);
            const msg = !lines.length
              ? 'Os itens desse pedido não estão disponíveis hoje'
              : dropped.length
                ? `Indisponível hoje: ${dropped.join(', ')}`
                : `${lines.reduce((n, l) => n + l.quantity, 0)} item(ns) na sacola, com os preços de hoje`;
            setToast(msg);
            setTimeout(() => setToast(''), dropped.length || !lines.length ? 4500 : 2500);
          }}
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
