import { PizzaSheet } from '@/components/catalog/pizza-sheet';
import type { Menu } from '@/lib/api';
import type { CartLine } from '@/lib/cart';

export interface PizzaStart {
  categoryId: string;
  sizeId?: string;
  flavorId?: string;
}

/** Montagem da pizza a partir do cardápio do painel (Novo pedido e site do garçom). */
export function MenuPizzaSheet({ menu, pick, allowUnavailable, onClose, onAdd }: { menu: Menu; pick: PizzaStart; allowUnavailable?: boolean; onClose: () => void; onAdd: (line: Omit<CartLine, 'key'>) => void }) {
  const cat = menu.categories.find((x) => x.id === pick.categoryId);
  if (!cat) return null;
  return (
    <PizzaSheet
      category={{
        ...cat,
        sizes: cat.sizes ?? [],
        // preço cobrado = promoção, quando há (igual à API)
        products: cat.products.map((p) => ({
          ...p,
          sizePrices: { ...p.sizePrices, ...p.sizePromoPrices },
          sizeRegularPrices: Object.fromEntries(Object.keys(p.sizePromoPrices ?? {}).map((sid) => [sid, p.sizePrices?.[sid] ?? 0])),
        })),
      }}
      groups={menu.optionGroups.map((g) => ({
        ...g,
        options: g.options.map((o) => ({ ...o, sizePrices: cat.optionSizePrices?.[o.id] })),
      }))}
      pricing={menu.pizzaPricing}
      initialSizeId={pick.sizeId}
      initialFlavorId={pick.flavorId}
      canOrder
      allowUnavailable={allowUnavailable}
      onClose={onClose}
      onAdd={onAdd}
    />
  );
}
