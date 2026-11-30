import type { Trx } from '../db/database.service';
import type { PricingGroup, PricingProduct } from './pricing';

/** Carrega do banco tudo que o priceCart precisa para os produtos do carrinho. */
export async function loadPricingData(trx: Trx, storeId: string, productIds: string[]) {
  const rows = await trx
    .selectFrom('products as p')
    .innerJoin('categories as c', 'c.id', 'p.categoryId')
    .select(['p.id', 'p.name', 'p.priceCents', 'p.promoPriceCents', 'p.isAvailable', 'p.showInCatalog', 'c.isActive as categoryActive'])
    .where('p.storeId', '=', storeId)
    .where('p.id', 'in', [...new Set(productIds)])
    .execute();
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
  const groupIds = [...new Set(links.map((l) => l.groupId))];
  const [groupRows, optionRows] = groupIds.length
    ? await Promise.all([
        trx.selectFrom('optionGroups').select(['id', 'name', 'minSelect', 'maxSelect']).where('id', 'in', groupIds).execute(),
        trx
          .selectFrom('options')
          .select(['id', 'groupId', 'name', 'priceCents', 'maxQuantity', 'isAvailable'])
          .where('groupId', 'in', groupIds)
          .execute(),
      ])
    : [[], []];

  const products = new Map<string, PricingProduct>(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        name: r.name,
        priceCents: r.priceCents,
        promoPriceCents: r.promoPriceCents,
        isAvailable: r.isAvailable,
        isSellable: r.showInCatalog && r.categoryActive,
        groupIds: links.filter((l) => l.productId === r.id).map((l) => l.groupId),
      },
    ]),
  );
  const groups = new Map<string, PricingGroup>(
    groupRows.map((g) => [g.id, { ...g, options: optionRows.filter((o) => o.groupId === g.id) }]),
  );
  return { products, groups };
}
