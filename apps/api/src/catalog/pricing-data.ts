import { isOffDay, saleDaysText } from '../common/sale-days';
import type { Trx } from '../db/database.service';
import type { CartItemInput, PricingData, PricingGroup, PricingPizzaCategory, PricingProduct } from './pricing';

/** Carrega do banco tudo que o priceCart precisa para os itens do carrinho (produtos comuns e pizzas). weekday = dia em que o pedido será feito, para os produtos com dias certos de venda. */
export async function loadPricingData(trx: Trx, storeId: string, items: CartItemInput[], weekday?: number): Promise<PricingData> {
  const offDay = (days: number[] | null) => (weekday !== undefined && days && isOffDay(days, weekday) ? saleDaysText(days) : null);
  const productIds = [...new Set(items.map((i) => i.productId).filter((x): x is string => !!x))];
  const pizzaCategoryIds = [...new Set(items.map((i) => i.pizza?.categoryId).filter((x): x is string => !!x))];

  const store = await trx.selectFrom('stores').select('pizzaPricing').where('id', '=', storeId).executeTakeFirstOrThrow();

  // ------------------------------------------------------------ produtos comuns
  const rows = productIds.length
    ? await trx
        .selectFrom('products as p')
        .innerJoin('categories as c', 'c.id', 'p.categoryId')
        .select(['p.id', 'p.name', 'p.priceCents', 'p.promoPriceCents', 'p.isAvailable', 'p.saleDays', 'p.showInCatalog', 'p.soldByWeight', 'p.openPrice', 'c.isActive as categoryActive'])
        .where('p.storeId', '=', storeId)
        .where('c.kind', '=', 'standard')
        .where('p.id', 'in', productIds)
        .execute()
    : [];
  const links = rows.length
    ? await trx
        .selectFrom('productOptionGroups')
        .select(['productId', 'groupId'])
        .where(
          'productId',
          'in',
          rows.map((r) => r.id),
        )
        .orderBy('sortOrder')
        .execute()
    : [];

  // --------------------------------------------------------------------- pizzas
  const cats = pizzaCategoryIds.length
    ? await trx
        .selectFrom('categories')
        .select(['id', 'name', 'isActive', 'itemLabel', 'choiceLabel'])
        .where('storeId', '=', storeId)
        .where('kind', '=', 'pizza')
        .where('id', 'in', pizzaCategoryIds)
        .execute()
    : [];
  const catIds = cats.map((c) => c.id);
  const [sizes, flavors, sizePrices, catLinks] = catIds.length
    ? await Promise.all([
        trx.selectFrom('categorySizes').select(['id', 'categoryId', 'name', 'maxFlavors']).where('categoryId', 'in', catIds).execute(),
        trx.selectFrom('products').select(['id', 'categoryId', 'name', 'isAvailable', 'saleDays', 'showInCatalog']).where('categoryId', 'in', catIds).execute(),
        trx
          .selectFrom('productSizePrices as psp')
          .innerJoin('products as p', 'p.id', 'psp.productId')
          .select(['psp.productId', 'psp.sizeId', 'psp.priceCents', 'psp.promoPriceCents'])
          .where('p.categoryId', 'in', catIds)
          .execute(),
        trx.selectFrom('categoryOptionGroups').select(['categoryId', 'groupId']).where('categoryId', 'in', catIds).orderBy('sortOrder').execute(),
      ])
    : [[], [], [], []];

  // ------------------------------------------------------- grupos de complementos
  const groupIds = [...new Set([...links.map((l) => l.groupId), ...catLinks.map((l) => l.groupId)])];
  const [groupRows, optionRows, optionSizeRows] = groupIds.length
    ? await Promise.all([
        trx.selectFrom('optionGroups').select(['id', 'name', 'minSelect', 'maxSelect']).where('id', 'in', groupIds).execute(),
        trx.selectFrom('options').select(['id', 'groupId', 'name', 'priceCents', 'maxQuantity', 'isAvailable']).where('groupId', 'in', groupIds).execute(),
        trx
          .selectFrom('optionSizePrices as osp')
          .innerJoin('options as o', 'o.id', 'osp.optionId')
          .select(['osp.optionId', 'osp.sizeId', 'osp.priceCents'])
          .where('o.groupId', 'in', groupIds)
          .execute(),
      ])
    : [[], [], []];

  const products = new Map<string, PricingProduct>(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        name: r.name,
        priceCents: r.priceCents,
        promoPriceCents: r.promoPriceCents,
        isAvailable: r.isAvailable,
        offDay: offDay(r.saleDays),
        isSellable: r.showInCatalog && r.categoryActive,
        soldByWeight: r.soldByWeight,
        openPrice: r.openPrice,
        groupIds: links.filter((l) => l.productId === r.id).map((l) => l.groupId),
      },
    ]),
  );

  const groups = new Map<string, PricingGroup>(
    groupRows.map((g) => [
      g.id,
      {
        ...g,
        options: optionRows
          .filter((o) => o.groupId === g.id)
          .map((o) => ({
            ...o,
            sizePrices: Object.fromEntries(optionSizeRows.filter((s) => s.optionId === o.id).map((s) => [s.sizeId, s.priceCents])),
          })),
      },
    ]),
  );

  const pizzas = new Map<string, PricingPizzaCategory>(
    cats.map((c) => [
      c.id,
      {
        id: c.id,
        name: c.name,
        itemLabel: c.itemLabel,
        choiceLabel: c.choiceLabel,
        isActive: c.isActive,
        sizes: new Map(sizes.filter((s) => s.categoryId === c.id).map((s) => [s.id, s])),
        flavors: new Map(
          flavors
            .filter((f) => f.categoryId === c.id)
            .map((f) => [
              f.id,
              {
                id: f.id,
                name: f.name,
                isAvailable: f.isAvailable,
                offDay: offDay(f.saleDays),
                showInCatalog: f.showInCatalog,
                // em promoção, cobra o preço promocional
                prices: Object.fromEntries(sizePrices.filter((p) => p.productId === f.id).map((p) => [p.sizeId, p.promoPriceCents ?? p.priceCents])),
              },
            ]),
        ),
        groupIds: catLinks.filter((l) => l.categoryId === c.id).map((l) => l.groupId),
      },
    ]),
  );

  return { products, groups, pizzas, pizzaPricing: store.pizzaPricing };
}
