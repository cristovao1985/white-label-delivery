'use client';

import { ChevronRight } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import type { PublicMenu, PublicProduct } from '@/lib/catalog';
import { pts } from '@/lib/points';
import { outLabel, sellsNow } from '@/lib/sale-days';

type Category = PublicMenu['categories'][number];
/** um produto (ou sabor) com a categoria dele */
export interface MenuItem {
  p: PublicProduct;
  c: Category;
}

/** Produtos em promoção: preço promocional, selo "Promoção" ou sabor com promoção em algum tamanho. */
export function promoItems(categories: Category[]): MenuItem[] {
  return categories.flatMap((c) =>
    c.products
      .filter((p) =>
        sellsNow(p) &&
        (c.kind === 'pizza' ? Object.keys(p.sizeRegularPrices ?? {}).length > 0 : p.promoPriceCents != null || /promo/i.test(p.badge ?? '')),
      )
      .map((p) => ({ p, c })),
  );
}

/** Mais pedidos da loja (60 dias), na ordem de vendas; produtos e sabores de pizza disponíveis. */
export function popularItems(categories: Category[], popular: string[] | undefined, max = 10): MenuItem[] {
  const byId = new Map(categories.flatMap((c) => c.products.filter((p) => sellsNow(p) && (c.kind !== 'pizza' || Object.keys(p.sizePrices ?? {}).length > 0)).map((p) => [p.id, { p, c }] as const)));
  return (popular ?? []).map((id) => byId.get(id)).filter((x): x is MenuItem => !!x).slice(0, max);
}

/** Preço do cartão: atual, antigo riscado e % de desconto (sabor: o menor preço entre os tamanhos). */
export function priceOf({ p, c }: MenuItem) {
  if (c.kind === 'pizza') {
    const sizes = Object.keys(p.sizePrices ?? {});
    const now = Math.min(...sizes.map((s) => p.sizePrices![s]));
    const promoSizes = Object.keys(p.sizeRegularPrices ?? {});
    const before = promoSizes.length ? Math.min(...promoSizes.map((s) => p.sizeRegularPrices![s])) : null;
    return { now, before: before && before > now ? before : null, from: sizes.length > 1 };
  }
  if (p.fromCents !== undefined) return { now: p.fromCents, before: null, from: p.fromCents > 0 };
  const now = p.promoPriceCents ?? p.priceCents;
  return { now, before: p.promoPriceCents != null ? p.priceCents : null, from: optionsAddPrice(p) && p.promoPriceCents == null };
}

/** Alguma opção muda o preço? Escolha de graça (sabor, carne) não conta. */
export const optionsAddPrice = (p: PublicProduct) => p.optionGroupIds.length > 0 && p.hasPaidOptions !== false;

/** Preço escrito; produto que só tem preço depois de escolher não mostra R$ 0,00. */
export const priceLabel = (p: PublicProduct, cents: number) => (p.fromCents === 0 ? 'Ver opções' : formatBRL(cents));

/** Os 3 mais pedidos da loja ganham a etiqueta "Mais pedido". */
export const topSellers = (popular: string[] | undefined) => new Set((popular ?? []).slice(0, 3));

/**
 * Etiquetas do cartão (no máximo 2): desconto, "Mais pedido" e o selo que a loja escreveu no produto.
 * O selo "Promoção" some quando o desconto já aparece.
 */
export function itemTags(item: MenuItem, top: boolean, off: number) {
  const tags: { label: string; className: string }[] = [];
  if (off >= 1) tags.push({ label: `-${off}%`, className: 'bg-emerald-600 text-white' });
  if (top) tags.push({ label: '🔥 Mais pedido', className: 'bg-amber-400 text-zinc-900' });
  const badge = item.p.badge?.trim();
  if (badge && !(off >= 1 && /promo/i.test(badge)) && !(top && /mais (vendido|pedido)/i.test(badge)))
    tags.push({ label: badge, className: 'bg-brand text-brand-contrast' });
  return tags.slice(0, 2);
}

/** Cartão vertical (carrossel e tela de promoções): foto, nome, preço e etiquetas. */
export function ItemCard({ item, onOpen, className = 'w-40 shrink-0', top = false, large = false, rewardPoints }: { item: MenuItem; onOpen: (i: MenuItem) => void; className?: string; top?: boolean; large?: boolean; /** é prêmio: quantos pontos custa */ rewardPoints?: number }) {
  const { p } = item;
  const { now, before, from } = priceOf(item);
  const off = before ? Math.round(((before - now) / before) * 100) : 0;
  const tags = itemTags(item, top, off);
  return (
    <button type="button" onClick={() => onOpen(item)} className={`flex flex-col overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 ring-zinc-200 transition hover:ring-brand ${className}`}>
      <span className={`relative block aspect-square w-full bg-zinc-100 ${large ? 'short:aspect-video' : ''}`}>
        {p.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-brand/10 text-3xl font-bold text-brand">{p.name[0]}</span>
        )}
        {tags.length > 0 && (
          <span className="absolute inset-x-2 top-2 flex flex-wrap gap-1">
            {tags.map((t) => (
              <span key={t.label} className={`rounded-full font-bold shadow ${large ? 'px-2 py-0.5 text-[11px] sm:px-3 sm:py-1 sm:text-sm' : 'px-2 py-0.5 text-xs'} ${t.className}`}>
                {t.label}
              </span>
            ))}
          </span>
        )}
      </span>
      <span className={`flex flex-1 flex-col gap-1 ${large ? 'p-2.5 sm:p-4 short:p-2!' : 'p-2.5'}`}>
        <span className={`line-clamp-2 break-words font-medium leading-snug ${large ? 'text-base sm:text-xl short:text-sm!' : 'text-sm'}`}>{p.name}</span>
        <span className={`mt-auto ${large ? 'text-base sm:text-lg short:text-sm!' : 'text-sm'}`}>
          {from && <span className="text-xs text-zinc-500">a partir de </span>}
          <span className={`font-semibold ${before ? 'text-emerald-700' : ''}`}>{priceLabel(item.p, now)}</span>
          {before && <span className="ml-1 inline-block text-xs text-zinc-400 line-through">{formatBRL(before)}</span>}
          {!!rewardPoints && <span className={`block font-medium text-zinc-600 ${large ? 'text-xs sm:text-sm short:text-xs!' : 'text-xs'}`}>ou {pts(rewardPoints)}</span>}
        </span>
      </span>
    </button>
  );
}

/** Sabor de pizza na lista: mesmo cartão dos outros produtos, com um preço só (os de cada tamanho aparecem ao montar). */
export function FlavorCard({ item, onOpen, top = false }: { item: MenuItem; onOpen: (i: MenuItem) => void; top?: boolean }) {
  const { p } = item;
  const { now, before, from } = priceOf(item);
  const off = before ? Math.round(((before - now) / before) * 100) : 0;
  const tags = itemTags(item, top, off);
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      disabled={!p.isAvailable}
      className="relative flex h-full w-full gap-3 rounded-2xl bg-white p-3 text-left shadow-sm ring-1 ring-zinc-200 transition hover:ring-brand disabled:opacity-60"
    >
      {tags.length > 0 && (
        <span className="absolute -top-2 right-3 z-[1] flex gap-1">
          {tags.map((t) => (
            <span key={t.label} className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide shadow-sm ${t.className}`}>
              {t.label}
            </span>
          ))}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{p.name}</span>
        {p.description && <span className="mt-0.5 line-clamp-2 text-sm text-zinc-500">{p.description}</span>}
        <span className="mt-auto pt-2 text-sm">
          {!p.isAvailable ? (
            <span className={`font-medium ${p.offToday ? 'text-amber-700' : 'text-red-600'}`}>{outLabel(p)}</span>
          ) : (
            Number.isFinite(now) && (
              <>
                {from && <span className="text-zinc-500">a partir de </span>}
                <span className={`font-semibold ${before ? 'text-emerald-700' : ''}`}>{formatBRL(now)}</span>
                {before && <span className="ml-1 text-zinc-400 line-through">{formatBRL(before)}</span>}
              </>
            )
          )}
        </span>
      </span>
      {p.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.imageUrl} alt="" loading="lazy" className="h-24 w-24 shrink-0 rounded-xl object-cover" />
      )}
    </button>
  );
}

/** Faixa com rolagem lateral: título, "Ver todas" (opcional) e os cartões. */
export function ItemsRow({ title, items, onOpen, onSeeAll, top, rewardPoints }: { rewardPoints?: Map<string, number>; title: string; items: MenuItem[]; onOpen: (i: MenuItem) => void; onSeeAll?: () => void; top?: Set<string> }) {
  if (!items.length) return null;
  return (
    <section className="pb-2 pt-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        {onSeeAll && (
          <button type="button" onClick={onSeeAll} className="flex items-center text-sm font-medium text-brand hover:underline">
            Ver todas <ChevronRight aria-hidden className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
        {items.map((i) => (
          <ItemCard key={`${i.c.id}-${i.p.id}`} item={i} onOpen={onOpen} top={top?.has(i.p.id)} rewardPoints={rewardPoints?.get(i.p.id)} />
        ))}
      </div>
    </section>
  );
}

/** Foto do cartão da categoria: a escolhida no painel ou a do primeiro produto com foto. */
export const categoryImage = (c: Category) => c.imageUrl || c.products.find((p) => p.imageUrl)?.imageUrl || null;

/** Formato "Categorias em grade": cartões grandes com foto; tocar abre a categoria. */
export function CategoryGrid({ categories, onOpen }: { categories: Category[]; onOpen: (c: Category) => void }) {
  return (
    <section className="pb-6 pt-4">
      <h2 className="mb-3 text-lg font-semibold">Categorias</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {categories.map((c) => {
          const img = categoryImage(c);
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onOpen(c)}
                className="flex h-full w-full flex-col overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 ring-zinc-200 transition hover:ring-brand"
              >
                <span className="block aspect-[4/3] w-full bg-zinc-100">
                  {img ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center bg-brand-secondary px-3 text-center text-lg font-bold text-brand-secondary-contrast">{c.name}</span>
                  )}
                </span>
                <span className="flex flex-1 flex-col p-3">
                  <span className="line-clamp-2 text-sm font-semibold uppercase leading-snug tracking-wide">{c.name}</span>
                  <span className="mt-0.5 text-xs text-zinc-500">
                    {c.products.length} {c.products.length === 1 ? 'item' : 'itens'}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
