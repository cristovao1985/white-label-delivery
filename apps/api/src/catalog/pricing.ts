/**
 * Validação e precificação do carrinho. Função pura (sem banco) para ser fácil de testar.
 * O preço SEMPRE é calculado aqui no servidor; o valor que vem do navegador nunca é usado.
 *
 * Dois tipos de item:
 * - produto comum: { productId, options }
 * - pizza montada: { pizza: { categoryId, sizeId, flavorIds }, options } (meio a meio, bordas da categoria)
 */

export interface PricingProduct {
  id: string;
  name: string;
  priceCents: number;
  promoPriceCents: number | null;
  isAvailable: boolean;
  /** fora do dia de venda: os dias por extenso ("na quinta e na sexta"); null = pode vender */
  offDay?: string | null;
  /** produto visível no catálogo e categoria ativa */
  isSellable: boolean;
  /** vendido a cada 100 g: preço de 100 g e quantidade em porções de 100 g */
  soldByWeight?: boolean;
  /** valor na hora (self-service por valor): o preço vem do item, não do cadastro */
  openPrice?: boolean;
  groupIds: string[];
}

export interface PricingGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: {
    id: string;
    name: string;
    priceCents: number;
    maxQuantity: number;
    isAvailable: boolean;
    /** preço da opção por tamanho de pizza (ex.: borda mais cara na grande) */
    sizePrices?: Record<string, number>;
  }[];
}

export interface PricingPizzaCategory {
  id: string;
  name: string;
  /** "Pizza", "Açaí"… (vazio = automático) */
  itemLabel?: string | null;
  /** Sabor, Produto ou Opção */
  choiceLabel?: string;
  isActive: boolean;
  sizes: Map<string, { id: string; name: string; maxFlavors: number }>;
  flavors: Map<string, { id: string; name: string; isAvailable: boolean; offDay?: string | null; showInCatalog: boolean; prices: Record<string, number> }>;
  /** bordas/adicionais da categoria inteira */
  groupIds: string[];
}

export interface PricingData {
  products: Map<string, PricingProduct>;
  groups: Map<string, PricingGroup>;
  pizzas: Map<string, PricingPizzaCategory>;
  /** pizza com mais de um sabor: pelo sabor mais caro ou pela média */
  pizzaPricing: 'highest' | 'average';
}

export interface PizzaPick {
  categoryId: string;
  sizeId: string;
  flavorIds: string[];
}

export interface CartItemInput {
  productId?: string | null;
  pizza?: PizzaPick | null;
  quantity: number;
  notes?: string | null;
  /** só no produto "valor na hora", lançado pela loja: o valor de uma unidade */
  priceCents?: number | null;
  options: { optionId: string; quantity: number }[];
}

export interface PricedOption {
  /** null para as linhas de sabor da pizza */
  optionId: string | null;
  groupName: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
}

export interface PricedItem {
  productId: string | null;
  pizza: PizzaPick | null;
  name: string;
  quantity: number;
  notes: string | null;
  unitPriceCents: number;
  totalCents: number;
  /** quantidade em porções de 100 g; unitPriceCents é o preço de 100 g e os complementos entram uma vez */
  soldByWeight: boolean;
  options: PricedOption[];
}

export interface PricingRules {
  /** Recusar produto/opção marcado como esgotado (catálogo: sim; gestor no painel: não) */
  enforceAvailability: boolean;
  /** Recusar produto fora do catálogo ou de categoria oculta (catálogo: sim; painel: não) */
  enforceSellable: boolean;
  /** Aceitar produto "valor na hora" com o preço do item (só a loja, no painel) */
  allowOpenPrice?: boolean;
  /** peso exato em gramas (fração da porção de 100 g): só no pedido lançado pela loja */
  allowExactWeight?: boolean;
}

const CATALOG_RULES: PricingRules = { enforceAvailability: true, enforceSellable: true };

export class CartError extends Error {
  constructor(
    message: string,
    public itemIndex?: number,
    /** acabou (produto, sabor ou opção existe, mas está em falta) */
    public soldOut = false,
    /** fora do dia de venda */
    public offDay = false,
  ) {
    super(message);
  }
}

const FRACTION = ['', '', '½', '⅓', '¼'];
/** limite de unidades por item (o produto vendido por peso vai até 500 x 100 g = 50 kg) */
const MAX_UNITS = 99;
const MAX_WEIGHT_UNITS = 500;
/** maior valor de um item "valor na hora": R$ 10.000,00 */
const MAX_OPEN_PRICE = 1_000_000;

/** Nome do item montado ("Pizza Grande", "Açaí 500 ml"): usa o nome do item da categoria, se houver. */
export function itemLabelOf(categoryName: string, itemLabel?: string | null) {
  return itemLabel?.trim() || (/pizza/i.test(categoryName) ? 'Pizza' : categoryName);
}

export function pizzaItemName(categoryName: string, sizeName: string, itemLabel?: string | null) {
  return `${itemLabelOf(categoryName, itemLabel)} ${sizeName}`;
}

/** Escolhas dos grupos de complementos: valida mínimo/máximo e devolve as opções com preço. */
function priceOptions(
  index: number,
  label: string,
  groupIds: string[],
  selected: CartItemInput['options'],
  groups: Map<string, PricingGroup>,
  rules: PricingRules,
  sizeId?: string,
): PricedOption[] {
  const chosenByGroup = new Map<string, PricedOption[]>();
  const seen = new Set<string>();
  for (const sel of selected) {
    if (seen.has(sel.optionId)) throw new CartError(`Opção repetida em "${label}"`, index);
    seen.add(sel.optionId);

    const group = groupIds.map((gid) => groups.get(gid)).find((g) => g?.options.some((o) => o.id === sel.optionId));
    const option = group?.options.find((o) => o.id === sel.optionId);
    if (!group || !option) throw new CartError(`Uma opção de "${label}" não existe mais`, index);
    if (rules.enforceAvailability && !option.isAvailable) throw new CartError(`"${option.name}" está indisponível`, index, true);
    if (sel.quantity < 1 || sel.quantity > option.maxQuantity) throw new CartError(`Quantidade inválida para "${option.name}"`, index);
    const price = sizeId && option.sizePrices?.[sizeId] !== undefined ? option.sizePrices[sizeId] : option.priceCents;
    const list = chosenByGroup.get(group.id) ?? [];
    list.push({ optionId: option.id, groupName: group.name, name: option.name, unitPriceCents: price, quantity: sel.quantity });
    chosenByGroup.set(group.id, list);
  }

  for (const gid of groupIds) {
    const group = groups.get(gid);
    if (!group) continue;
    const total = (chosenByGroup.get(gid) ?? []).reduce((n, o) => n + o.quantity, 0);
    if (total < group.minSelect) {
      throw new CartError(
        group.minSelect === 1 ? `Escolha uma opção em "${group.name}" (${label})` : `Escolha pelo menos ${group.minSelect} em "${group.name}" (${label})`,
        index,
      );
    }
    if (total > group.maxSelect) throw new CartError(`Escolha no máximo ${group.maxSelect} em "${group.name}" (${label})`, index);
  }
  return groupIds.flatMap((gid) => chosenByGroup.get(gid) ?? []);
}

export function priceCart(items: CartItemInput[], data: PricingData, rules: PricingRules = CATALOG_RULES): { items: PricedItem[]; subtotalCents: number } {
  if (!items.length) throw new CartError('O carrinho está vazio');

  const priced = items.map((item, index): PricedItem => {
    // ---------------------------------------------------------- pizza montada
    if (item.pizza) {
      const { categoryId, sizeId, flavorIds } = item.pizza;
      const cat = data.pizzas.get(categoryId);
      if (!cat || (rules.enforceSellable && !cat.isActive)) throw new CartError('Este item não está mais no cardápio', index);
      const choice = (cat.choiceLabel ?? 'Sabor').toLowerCase();
      const label = itemLabelOf(cat.name, cat.itemLabel);
      const size = cat.sizes.get(sizeId);
      if (!size) throw new CartError('Tamanho inválido', index);
      const unique = [...new Set(flavorIds)];
      if (unique.length === 0) throw new CartError(`Escolha pelo menos um(a) ${choice} (${label} ${size.name})`, index);
      if (unique.length !== flavorIds.length) throw new CartError(`${cat.choiceLabel ?? 'Sabor'} repetido no mesmo item`, index);
      if (unique.length > size.maxFlavors) {
        const plural = ({ sabor: 'sabores', produto: 'produtos', opção: 'opções' } as Record<string, string>)[choice] ?? `${choice}s`;
        throw new CartError(`${label} ${size.name} aceita ${size.maxFlavors > 1 ? `até ${size.maxFlavors} ${plural}` : `só 1 ${choice}`}`, index);
      }
      const flavors = unique.map((fid) => {
        const f = cat.flavors.get(fid);
        if (!f || (rules.enforceSellable && !f.showInCatalog)) throw new CartError('Uma escolha não está mais no cardápio', index);
        if (rules.enforceAvailability && !f.isAvailable) throw new CartError(`"${f.name}" está esgotado`, index, true);
        if (rules.enforceAvailability && f.offDay) throw new CartError(`"${f.name}" só está à venda ${f.offDay}`, index, true, true);
        const price = f.prices[sizeId];
        if (price === undefined) throw new CartError(`"${f.name}" não é vendido no tamanho ${size.name}`, index);
        return { ...f, price };
      });
      const prices = flavors.map((f) => f.price);
      const base = data.pizzaPricing === 'average' ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : Math.max(...prices);

      const name = pizzaItemName(cat.name, size.name, cat.itemLabel);
      const extras = priceOptions(index, name, cat.groupIds, item.options, data.groups, rules, sizeId);
      const flavorLines: PricedOption[] = flavors.map((f) => ({
        optionId: null,
        groupName: 'Sabor',
        name: flavors.length > 1 ? `${FRACTION[flavors.length]} ${f.name}` : f.name,
        unitPriceCents: 0,
        quantity: 1,
      }));
      if (item.quantity > MAX_UNITS) throw new CartError(`Quantidade máxima: ${MAX_UNITS}`, index);
      if (!Number.isInteger(item.quantity)) throw new CartError('Quantidade inválida', index);
      const unitPriceCents = base + extras.reduce((n, o) => n + o.unitPriceCents * o.quantity, 0);
      return {
        productId: null,
        pizza: { categoryId, sizeId, flavorIds: unique },
        name,
        quantity: item.quantity,
        notes: item.notes?.trim() || null,
        unitPriceCents,
        totalCents: unitPriceCents * item.quantity,
        soldByWeight: false,
        options: [...flavorLines, ...extras],
      };
    }

    // --------------------------------------------------------- produto comum
    if (!item.productId) throw new CartError('Item inválido no carrinho', index);
    const product = data.products.get(item.productId);
    if (!product || (rules.enforceSellable && !product.isSellable)) throw new CartError('Um produto do carrinho não está mais no cardápio', index);
    if (rules.enforceAvailability && !product.isAvailable) throw new CartError(`"${product.name}" está esgotado`, index, true);
    if (rules.enforceAvailability && product.offDay) throw new CartError(`"${product.name}" só está à venda ${product.offDay}`, index, true, true);

    // valor na hora: só a loja lança, e o valor vem do item (ex.: self-service pela balança)
    if (product.openPrice && !rules.allowOpenPrice) throw new CartError('Um produto do carrinho não está mais no cardápio', index);
    if (product.openPrice && (item.priceCents == null || item.priceCents < 1 || item.priceCents > MAX_OPEN_PRICE))
      throw new CartError(`Informe o valor de "${product.name}"`, index);
    const options = priceOptions(index, product.name, product.groupIds, item.options, data.groups, rules);
    const base = product.openPrice ? item.priceCents! : (product.promoPriceCents ?? product.priceCents);
    const extras = options.reduce((n, o) => n + o.unitPriceCents * o.quantity, 0);
    const byWeight = !!product.soldByWeight && !product.openPrice;
    if (item.quantity > (byWeight ? MAX_WEIGHT_UNITS : MAX_UNITS))
      throw new CartError(byWeight ? `"${product.name}": no máximo ${MAX_WEIGHT_UNITS / 10} kg` : `Quantidade máxima: ${MAX_UNITS}`, index);
    // gramas exatas (347 g): só a loja lança; o cliente escolhe de 100 em 100 g
    if (!Number.isInteger(item.quantity) && !(byWeight && rules.allowExactWeight)) throw new CartError(byWeight ? `"${product.name}": escolha de 100 em 100 g` : 'Quantidade inválida', index);
    // por peso: preço de 100 g x porções, e os complementos uma vez só (ex.: "fatiado")
    const unitPriceCents = byWeight ? base : base + extras;
    return {
      productId: product.id,
      pizza: null,
      name: product.name,
      quantity: item.quantity,
      notes: item.notes?.trim() || null,
      unitPriceCents,
      totalCents: byWeight ? Math.round(base * item.quantity) + extras : unitPriceCents * item.quantity,
      soldByWeight: byWeight,
      options,
    };
  });

  return { items: priced, subtotalCents: priced.reduce((n, i) => n + i.totalCents, 0) };
}

/**
 * Produto com preço zero que só custa algo na escolha obrigatória (tamanho, sabor): o menor valor
 * possível, para mostrar "a partir de". Zero = não dá para saber antes de escolher.
 */
export function startingCents(groups: { minSelect: number; options: { priceCents: number; maxQuantity: number; isAvailable: boolean }[] }[]) {
  return groups.reduce((sum, g) => {
    const prices = g.options.filter((o) => o.isAvailable).flatMap((o) => Array<number>(Math.min(o.maxQuantity || 1, g.minSelect)).fill(o.priceCents));
    return sum + prices.sort((a, b) => a - b).slice(0, g.minSelect).reduce((n, v) => n + v, 0);
  }, 0);
}
