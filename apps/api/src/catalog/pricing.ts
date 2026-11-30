/**
 * Validação e precificação do carrinho. Função pura (sem banco) para ser fácil de testar.
 * O preço SEMPRE é calculado aqui no servidor; o valor que vem do navegador nunca é usado.
 */

export interface PricingProduct {
  id: string;
  name: string;
  priceCents: number;
  promoPriceCents: number | null;
  isAvailable: boolean;
  /** produto visível no catálogo e categoria ativa */
  isSellable: boolean;
  groupIds: string[];
}

export interface PricingGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: { id: string; name: string; priceCents: number; maxQuantity: number; isAvailable: boolean }[];
}

export interface CartItemInput {
  productId: string;
  quantity: number;
  notes?: string | null;
  options: { optionId: string; quantity: number }[];
}

export interface PricedOption {
  optionId: string;
  groupName: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
}

export interface PricedItem {
  productId: string;
  name: string;
  quantity: number;
  notes: string | null;
  unitPriceCents: number;
  totalCents: number;
  options: PricedOption[];
}

export class CartError extends Error {
  constructor(
    message: string,
    public itemIndex?: number,
  ) {
    super(message);
  }
}

export interface PricingRules {
  /** Recusar produto/opção marcado como esgotado (catálogo: sim; gestor no painel: não) */
  enforceAvailability: boolean;
  /** Recusar produto fora do catálogo ou de categoria oculta (catálogo: sim; painel: não) */
  enforceSellable: boolean;
}

const CATALOG_RULES: PricingRules = { enforceAvailability: true, enforceSellable: true };

export function priceCart(
  items: CartItemInput[],
  products: Map<string, PricingProduct>,
  groups: Map<string, PricingGroup>,
  rules: PricingRules = CATALOG_RULES,
): { items: PricedItem[]; subtotalCents: number } {
  if (!items.length) throw new CartError('O carrinho está vazio');

  const priced = items.map((item, index) => {
    const product = products.get(item.productId);
    if (!product || (rules.enforceSellable && !product.isSellable)) {
      throw new CartError('Um produto do carrinho não está mais no cardápio', index);
    }
    if (rules.enforceAvailability && !product.isAvailable) throw new CartError(`"${product.name}" está esgotado`, index);

    // agrupa as escolhas por grupo do produto
    const chosenByGroup = new Map<string, PricedOption[]>();
    const seen = new Set<string>();
    for (const sel of item.options) {
      if (seen.has(sel.optionId)) throw new CartError(`Opção repetida em "${product.name}"`, index);
      seen.add(sel.optionId);

      const group = product.groupIds.map((gid) => groups.get(gid)).find((g) => g?.options.some((o) => o.id === sel.optionId));
      const option = group?.options.find((o) => o.id === sel.optionId);
      if (!group || !option) throw new CartError(`Uma opção de "${product.name}" não existe mais`, index);
      if (rules.enforceAvailability && !option.isAvailable) throw new CartError(`"${option.name}" está indisponível`, index);
      if (sel.quantity < 1 || sel.quantity > option.maxQuantity) {
        throw new CartError(`Quantidade inválida para "${option.name}"`, index);
      }
      const list = chosenByGroup.get(group.id) ?? [];
      list.push({ optionId: option.id, groupName: group.name, name: option.name, unitPriceCents: option.priceCents, quantity: sel.quantity });
      chosenByGroup.set(group.id, list);
    }

    // regras de mínimo/máximo de cada grupo do produto
    for (const gid of product.groupIds) {
      const group = groups.get(gid);
      if (!group) continue;
      const total = (chosenByGroup.get(gid) ?? []).reduce((n, o) => n + o.quantity, 0);
      if (total < group.minSelect) {
        throw new CartError(
          group.minSelect === 1
            ? `Escolha uma opção em "${group.name}" (${product.name})`
            : `Escolha pelo menos ${group.minSelect} em "${group.name}" (${product.name})`,
          index,
        );
      }
      if (total > group.maxSelect) throw new CartError(`Escolha no máximo ${group.maxSelect} em "${group.name}" (${product.name})`, index);
    }

    // opções na ordem dos grupos do produto
    const options = product.groupIds.flatMap((gid) => chosenByGroup.get(gid) ?? []);
    const base = product.promoPriceCents ?? product.priceCents;
    const unitPriceCents = base + options.reduce((n, o) => n + o.unitPriceCents * o.quantity, 0);
    return {
      productId: product.id,
      name: product.name,
      quantity: item.quantity,
      notes: item.notes?.trim() || null,
      unitPriceCents,
      totalCents: unitPriceCents * item.quantity,
      options,
    };
  });

  return { items: priced, subtotalCents: priced.reduce((n, i) => n + i.totalCents, 0) };
}
