'use client';

import { useEffect, useMemo, useState } from 'react';
import { itemTags, popularItems, priceLabel, priceOf, promoItems, topSellers, type MenuItem } from '@/components/catalog/menu-highlights';
import { formatBRL } from '@/lib/api';
import type { PublicMenu } from '@/lib/catalog';
import { sellsNow } from '@/lib/sale-days';

/** tempo de cada produto na tela */
const SLIDE_MS = 6_000;
/** no máximo tantos produtos no slide */
const MAX = 15;

/**
 * Produtos do slide da tela inicial do totem: promoções, mais pedidos e depois os demais,
 * só os disponíveis e com foto (sem foto o slide fica sem graça).
 */
export function slideItems(menu: PublicMenu): MenuItem[] {
  const categories = menu.categories;
  const seen = new Set<string>();
  const out: MenuItem[] = [];
  const push = (list: MenuItem[]) => {
    for (const i of list) {
      if (out.length >= MAX) return;
      if (!sellsNow(i.p) || !i.p.imageUrl || seen.has(i.p.id) || !Number.isFinite(priceOf(i).now)) continue;
      seen.add(i.p.id);
      out.push(i);
    }
  };
  if (menu.branding.showPromos !== false) push(promoItems(categories));
  if (menu.branding.showPopular !== false) push(popularItems(categories, menu.popular, MAX));
  push(categories.flatMap((c) => c.products.map((p) => ({ p, c }))));
  return out;
}

/** Tela inicial do totem com os produtos passando, enquanto ninguém está pedindo. */
export function WelcomeSlides({ menu, items, onStart }: { menu: PublicMenu; items: MenuItem[]; onStart: () => void }) {
  const [index, setIndex] = useState(0);
  const top = useMemo(() => topSellers(menu.popular), [menu.popular]);
  const { branding } = menu;
  const at = index % items.length;

  useEffect(() => {
    if (items.length < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % items.length), SLIDE_MS);
    return () => clearInterval(t);
  }, [items.length]);

  const item = items[at];
  const { now, before, from } = priceOf(item);
  const off = before ? Math.round(((before - now) / before) * 100) : 0;
  const tags = itemTags(item, top.has(item.p.id), off);

  return (
    <button type="button" onClick={onStart} className="relative flex h-dvh w-full flex-col overflow-hidden bg-zinc-950 text-left text-white">
      {/* fotos empilhadas: a atual aparece por cima com um leve zoom */}
      {items.map((i, n) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={i.p.id}
          src={i.p.imageUrl!}
          alt=""
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${n === at ? 'opacity-100' : 'opacity-0'}`}
          style={n === at ? { animation: `kiosk-zoom ${SLIDE_MS + 1000}ms linear both` } : undefined}
        />
      ))}
      <span className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/10 to-black/90" />

      {/* loja */}
      <span className="relative flex items-center gap-4 p-6 sm:p-8 low:p-5 short:p-3!">
        {branding.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="h-16 w-16 shrink-0 rounded-2xl bg-white object-contain p-1 shadow-xl sm:h-20 sm:w-20 short:h-10! short:w-10!" />
        )}
        <span className="text-3xl font-black drop-shadow sm:text-4xl short:text-xl!">{branding.displayName}</span>
      </span>

      {/* produto da vez */}
      <span key={item.p.id} className="relative mt-auto flex shrink-0 flex-col gap-3 px-6 pb-4 sm:px-10 low:gap-1.5 short:gap-1! short:pb-1! animate-[kiosk-in_700ms_ease-out_both]">
        {tags.length > 0 && (
          <span className="flex flex-wrap gap-2">
            {tags.map((t) => (
              <span key={t.label} className={`rounded-full px-4 py-1.5 text-lg font-bold shadow short:px-3! short:py-0.5! short:text-sm! ${t.className}`}>
                {t.label}
              </span>
            ))}
          </span>
        )}
        <span className="line-clamp-2 text-4xl font-black leading-tight drop-shadow sm:text-6xl low:line-clamp-1 low:text-4xl short:line-clamp-1! short:text-2xl!">{item.p.name}</span>
        {item.p.description && <span className="line-clamp-2 max-w-3xl text-xl text-white/85 sm:text-2xl low:hidden short:hidden">{item.p.description}</span>}
        <span className="flex items-baseline gap-3 text-3xl sm:text-5xl low:text-3xl short:text-2xl!">
          {from && <span className="text-xl text-white/80 sm:text-2xl">a partir de</span>}
          <span className="font-black">{priceLabel(item.p, now)}</span>
          {before && <span className="text-xl text-white/60 line-through sm:text-3xl">{formatBRL(before)}</span>}
        </span>
      </span>

      {/* fazer pedido: no rodapé, sempre à vista, sem cobrir a foto */}
      <span data-start className="relative flex shrink-0 flex-col items-center gap-2 px-6 pb-6 low:gap-1.5 low:pb-4 short:gap-1! short:pb-2!">
        {items.length > 1 && (
          <span className="flex gap-1.5 pb-1" aria-hidden>
            {items.map((i, n) => (
              <span key={i.p.id} className={`h-1.5 rounded-full transition-all ${n === at ? 'w-8 bg-white' : 'w-1.5 bg-white/40'}`} />
            ))}
          </span>
        )}
        <span
          data-cta
          className="animate-[kiosk-pulse_2s_ease-in-out_infinite] whitespace-nowrap rounded-full bg-brand px-8 py-4 text-xl font-bold text-brand-contrast shadow-xl sm:px-10 sm:text-2xl low:py-3 low:text-xl short:px-6! short:py-2! short:text-base!"
        >
          Toque para fazer seu pedido
        </span>
        <span className="text-base font-medium text-white/90 sm:text-lg low:text-base short:text-xs!">Pagamento no caixa</span>
      </span>
    </button>
  );
}
