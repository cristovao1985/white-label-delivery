'use client';

import { useState } from 'react';
import { Check, Plus, UtensilsCrossed } from 'lucide-react';
import { formatBRL } from '@/lib/api';
import type { CartLine } from '@/lib/cart';
import { minRequired, type PublicMenu, type PublicProduct } from '@/lib/catalog';

const MAX = 6;

/**
 * "Peça também": produtos de outras categorias que o cliente ainda não pegou
 * (bebida para quem só pediu lanche, sobremesa...), os mais vendidos da loja primeiro.
 */
export function pickSuggestions(menu: PublicMenu, lines: CartLine[]): PublicProduct[] {
  if (!lines.length) return [];
  const inCart = new Set(lines.map((l) => l.productId).filter(Boolean));
  const catOf = new Map(menu.categories.flatMap((c) => c.products.map((p) => [p.id, c.id] as const)));
  const usedCats = new Set([...lines.map((l) => l.pizza?.categoryId ?? catOf.get(l.productId))].filter(Boolean));
  const rank = new Map((menu.popular ?? []).map((id, i) => [id, i]));

  const candidates = menu.categories
    .filter((c) => c.kind !== 'pizza' && !usedCats.has(c.id))
    .flatMap((c, ci) => c.products.filter((p) => p.isAvailable && !inCart.has(p.id)).map((p, pi) => ({ p, cat: c.id, order: ci * 1000 + pi })))
    .sort((a, b) => (rank.get(a.p.id) ?? 10_000 + a.order) - (rank.get(b.p.id) ?? 10_000 + b.order));

  // no máximo 2 de cada categoria, para variar
  const perCat = new Map<string, number>();
  const out: PublicProduct[] = [];
  for (const { p, cat } of candidates) {
    if ((perCat.get(cat) ?? 0) >= 2) continue;
    perCat.set(cat, (perCat.get(cat) ?? 0) + 1);
    out.push(p);
    if (out.length === MAX) break;
  }
  return out;
}

export function Upsell({
  products,
  menu,
  onAdd,
  onOpen,
}: {
  products: PublicProduct[];
  menu: PublicMenu;
  onAdd: (line: Omit<CartLine, 'key'>) => void;
  /** produto com escolha obrigatória (tamanho, ponto da carne...): abre a ficha dele */
  onOpen: (p: PublicProduct) => void;
}) {
  const [added, setAdded] = useState<string[]>([]);
  if (!products.length) return null;
  const groups = new Map(menu.optionGroups.map((g) => [g.id, g]));
  const needsChoice = (p: PublicProduct) => p.optionGroupIds.some((id) => (groups.get(id)?.minSelect ?? 0) > 0);

  // preço só no tamanho escolhido: mostra o menor, em vez de R$ 0,00
  function priceText(p: PublicProduct) {
    const base = p.promoPriceCents ?? p.priceCents;
    if (base) return formatBRL(base);
    const least = minRequired(p.optionGroupIds.flatMap((id) => groups.get(id) ?? []));
    return least ? `a partir de ${formatBRL(least)}` : 'Escolher opções';
  }

  function add(p: PublicProduct) {
    // escolha obrigatória ou peso a escolher: abre a ficha do produto
    if (needsChoice(p) || p.soldByWeight) return onOpen(p);
    onAdd({ productId: p.id, name: p.name, imageUrl: p.imageUrl, unitPriceCents: p.promoPriceCents ?? p.priceCents, quantity: 1, notes: '', options: [] });
    setAdded((a) => [...a, p.id]);
  }

  return (
    <section className="border-t border-zinc-100 px-5 py-4">
      <h3 className="mb-2 text-sm font-semibold">Peça também</h3>
      <ul className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1">
        {products.map((p) => {
          const done = added.includes(p.id);
          return (
            <li key={p.id} className="w-32 shrink-0">
              <button
                type="button"
                onClick={() => add(p)}
                className="flex w-full flex-col overflow-hidden rounded-xl bg-white text-left ring-1 ring-zinc-200 hover:ring-zinc-400"
              >
                <span className="relative flex aspect-[4/3] w-full items-center justify-center bg-zinc-100">
                  {p.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.imageUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <UtensilsCrossed aria-hidden strokeWidth={1.5} className="h-7 w-7 text-zinc-400" />
                  )}
                  <span
                    className={`absolute bottom-1.5 right-1.5 flex h-7 w-7 items-center justify-center rounded-full shadow ${done ? 'bg-emerald-600 text-white' : 'bg-brand text-brand-contrast'}`}
                  >
                    {done ? <Check aria-hidden className="h-4 w-4" /> : <Plus aria-hidden className="h-4 w-4" />}
                  </span>
                </span>
                <span className="flex flex-col gap-0.5 p-2">
                  <span className="line-clamp-2 text-xs font-medium leading-tight">{p.name}</span>
                  <span className="text-xs text-zinc-600">{priceText(p)}</span>
                </span>
              </button>
              <span className="sr-only" aria-live="polite">
                {done ? `${p.name} na sacola` : ''}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
