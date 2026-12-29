import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { byName } from '../common/by-name';
import { isOffDay, storeSaleDay } from '../common/sale-days';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { isImageRef } from '../common/image-ref';
import { DatabaseService, Trx } from '../db/database.service';
import {
  CategoryProductsGroupDto,
  CreateCategoryDto,
  CreateProductDto,
  SaveFlavorsDto,
  SaveOptionGroupDto,
  SaveOptionSizePricesDto,
  SaveSizesDto,
  UpdateCategoryDto,
  UpdateProductDto,
} from './menu.dto';

const CATEGORY_COLUMNS = ['id', 'name', 'description', 'sortOrder', 'isActive', 'kind', 'itemLabel', 'choiceLabel', 'imageUrl', 'kitchenStation'] as const;
const PRODUCT_COLUMNS = [
  'id',
  'categoryId',
  'name',
  'description',
  'imageUrl',
  'priceCents',
  'promoPriceCents',
  'badge',
  'sku',
  'serves',
  'soldByWeight',
  'openPrice',
  'showInCatalog',
  'isAvailable',
  'saleDays',
  'sortOrder',
] as const;
const OPTION_COLUMNS = ['id', 'groupId', 'name', 'description', 'priceCents', 'maxQuantity', 'isAvailable', 'sortOrder'] as const;

@Injectable()
export class MenuService {
  constructor(private readonly database: DatabaseService) {}

  // ---------------------------------------------------------------- leitura

  /** Cardápio completo da loja para o painel: categorias > produtos + grupos de complementos. */
  getMenu(user: AuthUser, storeId: string) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const { pizzaPricing } = await trx.selectFrom('stores').select('pizzaPricing').where('id', '=', storeId).executeTakeFirstOrThrow();
      const [categories, products, links, optionGroups, today] = await Promise.all([
        trx.selectFrom('categories').select(CATEGORY_COLUMNS).where('storeId', '=', storeId).orderBy('sortOrder').orderBy('name').execute(),
        trx.selectFrom('products').select(PRODUCT_COLUMNS).where('storeId', '=', storeId).orderBy('sortOrder').orderBy('name').execute(),
        trx
          .selectFrom('productOptionGroups as pog')
          .innerJoin('products as p', 'p.id', 'pog.productId')
          .select(['pog.productId', 'pog.groupId'])
          .where('p.storeId', '=', storeId)
          .orderBy('pog.sortOrder')
          .execute(),
        this.loadGroups(trx, storeId),
        storeSaleDay(trx, storeId),
      ]);

      const groupIdsByProduct = new Map<string, string[]>();
      for (const l of links) groupIdsByProduct.set(l.productId, [...(groupIdsByProduct.get(l.productId) ?? []), l.groupId]);

      // extras das categorias do tipo pizza
      const pizzaIds = categories.filter((c) => c.kind === 'pizza').map((c) => c.id);
      const [sizes, sizePrices, catGroups, optionPrices] = pizzaIds.length
        ? await Promise.all([
            trx
              .selectFrom('categorySizes')
              .select(['id', 'categoryId', 'name', 'slices', 'maxFlavors', 'sortOrder'])
              .where('categoryId', 'in', pizzaIds)
              .orderBy('sortOrder')
              .execute(),
            trx
              .selectFrom('productSizePrices as psp')
              .innerJoin('categorySizes as s', 's.id', 'psp.sizeId')
              .select(['psp.productId', 'psp.sizeId', 'psp.priceCents', 'psp.promoPriceCents'])
              .where('s.categoryId', 'in', pizzaIds)
              .execute(),
            trx.selectFrom('categoryOptionGroups').select(['categoryId', 'groupId']).where('categoryId', 'in', pizzaIds).orderBy('sortOrder').execute(),
            trx
              .selectFrom('optionSizePrices as osp')
              .innerJoin('categorySizes as s', 's.id', 'osp.sizeId')
              .select(['osp.optionId', 'osp.sizeId', 'osp.priceCents', 's.categoryId'])
              .where('s.categoryId', 'in', pizzaIds)
              .execute(),
          ])
        : [[], [], [], []];

      return {
        categories: categories.map((c) => ({
          ...c,
          products: products
            .filter((p) => p.categoryId === c.id)
            .sort(byName)
            .map((p) => ({
              ...p,
              /** tem dias certos de venda e hoje não é um deles */
              offToday: isOffDay(p.saleDays, today),
              optionGroupIds: groupIdsByProduct.get(p.id) ?? [],
              sizePrices: Object.fromEntries(sizePrices.filter((s) => s.productId === p.id).map((s) => [s.sizeId, s.priceCents])),
              sizePromoPrices: Object.fromEntries(
                sizePrices.filter((s) => s.productId === p.id && s.promoPriceCents != null).map((s) => [s.sizeId, s.promoPriceCents!]),
              ),
            })),
          ...(c.kind === 'pizza'
            ? {
                sizes: sizes.filter((s) => s.categoryId === c.id).map(({ categoryId: _c, ...s }) => s),
                categoryGroupIds: catGroups.filter((g) => g.categoryId === c.id).map((g) => g.groupId),
                /** preço de cada opção (borda) por tamanho: { optionId: { sizeId: centavos } } */
                optionSizePrices: optionPrices
                  .filter((o) => o.categoryId === c.id)
                  .reduce<Record<string, Record<string, number>>>((acc, o) => {
                    (acc[o.optionId] ??= {})[o.sizeId] = o.priceCents;
                    return acc;
                  }, {}),
              }
            : {}),
        })),
        optionGroups,
        pizzaPricing,
      };
    });
  }

  // ------------------------------------------------------------- categorias

  createCategory(user: AuthUser, storeId: string, dto: CreateCategoryDto) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const sortOrder = await this.nextSortOrder(trx, 'categories', storeId);
      return trx
        .insertInto('categories')
        .values({ ...dto, storeId, tenantId: user.tenantId, sortOrder })
        .returning(CATEGORY_COLUMNS)
        .executeTakeFirstOrThrow();
    });
  }

  async updateCategory(user: AuthUser, id: string, dto: UpdateCategoryDto) {
    const row = await this.database.withTenant(user, (trx) =>
      trx.updateTable('categories').set(dto).where('id', '=', id).returning(CATEGORY_COLUMNS).executeTakeFirst(),
    );
    if (!row) throw new NotFoundException('Categoria não encontrada');
    return row;
  }

  deleteCategory(user: AuthUser, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const { count } = await trx
        .selectFrom('products')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('categoryId', '=', id)
        .executeTakeFirstOrThrow();
      if (Number(count) > 0) {
        throw new ConflictException('A categoria tem produtos. Mova ou exclua os produtos antes.');
      }
      const res = await trx.deleteFrom('categories').where('id', '=', id).executeTakeFirst();
      if (!res.numDeletedRows) throw new NotFoundException('Categoria não encontrada');
    });
  }

  reorderCategories(user: AuthUser, storeId: string, ids: string[]) {
    return this.database.withTenant(user, async (trx) => {
      await Promise.all(
        ids.map((id, i) => trx.updateTable('categories').set({ sortOrder: i }).where('id', '=', id).where('storeId', '=', storeId).execute()),
      );
    });
  }

  // --------------------------------------------------------------- produtos

  createProduct(user: AuthUser, storeId: string, dto: CreateProductDto) {
    this.checkPromo(dto.priceCents, dto.promoPriceCents);
    const { optionGroupIds, ...data } = dto;
    return this.database.withTenant(user, async (trx) => {
      await this.assertCategoryInStore(trx, data.categoryId, storeId);
      const sortOrder = await this.nextSortOrder(trx, 'products', storeId, data.categoryId);
      const product = await trx
        .insertInto('products')
        .values({ ...data, storeId, tenantId: user.tenantId, sortOrder })
        .returning(PRODUCT_COLUMNS)
        .executeTakeFirstOrThrow();
      const ids = await this.setProductGroups(trx, user, product.id, storeId, optionGroupIds ?? []);
      return { ...product, optionGroupIds: ids };
    });
  }

  updateProduct(user: AuthUser, id: string, dto: UpdateProductDto) {
    const { optionGroupIds, ...data } = dto;
    return this.database.withTenant(user, async (trx) => {
      const current = await trx
        .selectFrom('products')
        .select(['storeId', 'priceCents', 'promoPriceCents', 'categoryId'])
        .where('id', '=', id)
        .executeTakeFirst();
      if (!current) throw new NotFoundException('Produto não encontrado');

      this.checkPromo(
        data.priceCents ?? current.priceCents,
        data.promoPriceCents !== undefined ? data.promoPriceCents : current.promoPriceCents,
      );

      const patch: typeof data & { sortOrder?: number } = { ...data };
      /** virou sabor de categoria com tamanhos: complementos passam a ser os da categoria */
      let toSized = false;
      if (data.categoryId && data.categoryId !== current.categoryId) {
        await this.assertCategoryInStore(trx, data.categoryId, current.storeId);
        // ao mudar de categoria, vai para o fim da nova
        patch.sortOrder = await this.nextSortOrder(trx, 'products', current.storeId, data.categoryId);
        const converted = await this.convertForCategory(trx, user, id, current.categoryId, data.categoryId);
        Object.assign(patch, converted.prices);
        toSized = converted.toSized;
      }

      const product = Object.keys(patch).length
        ? await trx.updateTable('products').set(patch).where('id', '=', id).returning(PRODUCT_COLUMNS).executeTakeFirstOrThrow()
        : await trx.selectFrom('products').select(PRODUCT_COLUMNS).where('id', '=', id).executeTakeFirstOrThrow();

      const groupIds =
        optionGroupIds !== undefined && !toSized
          ? await this.setProductGroups(trx, user, id, current.storeId, optionGroupIds)
          : (
              await trx
                .selectFrom('productOptionGroups')
                .select('groupId')
                .where('productId', '=', id)
                .orderBy('sortOrder')
                .execute()
            ).map((r) => r.groupId);

      return { ...product, optionGroupIds: groupIds };
    });
  }

  /**
   * Produto trocando de categoria. Se o tipo muda, converte os preços:
   * - comum → com tamanhos: o preço atual vale para todos os tamanhos (ajuste depois na tabela);
   *   os complementos do produto saem, porque valem os da categoria;
   * - com tamanhos → com tamanhos: preços passam pelo nome do tamanho ("Grande" → "Grande");
   *   sem nenhum tamanho igual, o menor preço vale para todos;
   * - com tamanhos → comum: fica o menor preço ("a partir de").
   */
  private async convertForCategory(trx: Trx, user: AuthUser, productId: string, fromId: string, toId: string) {
    const cats = await trx.selectFrom('categories').select(['id', 'kind']).where('id', 'in', [fromId, toId]).execute();
    const from = cats.find((c) => c.id === fromId)?.kind ?? 'standard';
    const to = cats.find((c) => c.id === toId)?.kind ?? 'standard';
    if (to === 'standard') {
      if (from === 'pizza') await trx.deleteFrom('productSizePrices').where('productId', '=', productId).execute();
      return { prices: {}, toSized: false };
    }

    const sizes = await trx.selectFrom('categorySizes').select(['id', 'name']).where('categoryId', '=', toId).execute();
    if (!sizes.length) throw new BadRequestException('Cadastre os tamanhos da categoria de destino antes de mover o produto para ela');
    const product = await trx.selectFrom('products').select(['priceCents', 'promoPriceCents']).where('id', '=', productId).executeTakeFirstOrThrow();
    const fallback = product.promoPriceCents ?? product.priceCents;

    let prices = sizes.map((s) => ({ sizeId: s.id, priceCents: fallback }));
    if (from === 'pizza') {
      const old = await trx
        .selectFrom('productSizePrices as psp')
        .innerJoin('categorySizes as cs', 'cs.id', 'psp.sizeId')
        .select(['cs.name', 'psp.priceCents'])
        .where('psp.productId', '=', productId)
        .execute();
      const byName = new Map(old.map((o) => [o.name.trim().toLowerCase(), o.priceCents]));
      const matched = sizes.filter((s) => byName.has(s.name.trim().toLowerCase())).map((s) => ({ sizeId: s.id, priceCents: byName.get(s.name.trim().toLowerCase())! }));
      if (matched.length) prices = matched;
      await trx.deleteFrom('productSizePrices').where('productId', '=', productId).execute();
    } else {
      await trx.deleteFrom('productOptionGroups').where('productId', '=', productId).execute();
    }
    await trx
      .insertInto('productSizePrices')
      .values(prices.map((p) => ({ tenantId: user.tenantId, productId, ...p })))
      .execute();
    // "a partir de" no catálogo = menor preço; promoção não existe em sabor
    return { prices: { priceCents: Math.min(...prices.map((p) => p.priceCents)), promoPriceCents: null }, toSized: true };
  }

  async deleteProduct(user: AuthUser, id: string) {
    const res = await this.database.withTenant(user, (trx) => trx.deleteFrom('products').where('id', '=', id).executeTakeFirst());
    if (!res.numDeletedRows) throw new NotFoundException('Produto não encontrado');
  }

  reorderProducts(user: AuthUser, categoryId: string, ids: string[]) {
    return this.database.withTenant(user, async (trx) => {
      await Promise.all(
        ids.map((id, i) =>
          trx.updateTable('products').set({ sortOrder: i }).where('id', '=', id).where('categoryId', '=', categoryId).execute(),
        ),
      );
    });
  }

  // ------------------------------------------------- grupos de complementos

  createOptionGroup(user: AuthUser, storeId: string, dto: SaveOptionGroupDto) {
    this.checkGroup(dto);
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const group = await trx
        .insertInto('optionGroups')
        .values({ name: dto.name, minSelect: dto.minSelect, maxSelect: dto.maxSelect, storeId, tenantId: user.tenantId })
        .returning('id')
        .executeTakeFirstOrThrow();
      await this.saveOptions(trx, user, group.id, dto);
      return this.loadGroup(trx, group.id);
    });
  }

  /** Atualiza o grupo e sincroniza as opções: com id = atualiza, sem id = cria, ausentes = removidas. */
  updateOptionGroup(user: AuthUser, id: string, dto: SaveOptionGroupDto) {
    this.checkGroup(dto);
    return this.database.withTenant(user, async (trx) => {
      const updated = await trx
        .updateTable('optionGroups')
        .set({ name: dto.name, minSelect: dto.minSelect, maxSelect: dto.maxSelect })
        .where('id', '=', id)
        .returning('id')
        .executeTakeFirst();
      if (!updated) throw new NotFoundException('Grupo não encontrado');
      await this.saveOptions(trx, user, id, dto);
      return this.loadGroup(trx, id);
    });
  }

  async deleteOptionGroup(user: AuthUser, id: string) {
    // os vínculos com produtos caem junto (ON DELETE CASCADE)
    const res = await this.database.withTenant(user, (trx) => trx.deleteFrom('optionGroups').where('id', '=', id).executeTakeFirst());
    if (!res.numDeletedRows) throw new NotFoundException('Grupo não encontrado');
  }

  // ------------------------------------------------------------------ pizza

  private async assertPizzaCategory(trx: Trx, categoryId: string) {
    const cat = await trx.selectFrom('categories').select(['id', 'storeId', 'kind']).where('id', '=', categoryId).executeTakeFirst();
    if (!cat) throw new NotFoundException('Categoria não encontrada');
    if (cat.kind !== 'pizza') throw new BadRequestException('Esta categoria não é do tipo pizza');
    return cat;
  }

  /** Substitui os tamanhos da categoria (com id = atualiza, sem id = cria, ausentes = removidos com seus preços). */
  saveSizes(user: AuthUser, categoryId: string, dto: SaveSizesDto) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertPizzaCategory(trx, categoryId);
      const keep = dto.sizes.filter((s) => s.id).map((s) => s.id!);
      let del = trx.deleteFrom('categorySizes').where('categoryId', '=', categoryId);
      if (keep.length) del = del.where('id', 'not in', keep);
      await del.execute();
      for (const [i, s] of dto.sizes.entries()) {
        const values = { name: s.name.trim(), slices: s.slices ?? null, maxFlavors: s.maxFlavors, sortOrder: i };
        if (s.id) {
          const r = await trx.updateTable('categorySizes').set(values).where('id', '=', s.id).where('categoryId', '=', categoryId).executeTakeFirst();
          if (!r.numUpdatedRows) throw new BadRequestException('Tamanho não pertence a esta categoria');
        } else {
          await trx.insertInto('categorySizes').values({ ...values, categoryId, tenantId: user.tenantId }).execute();
        }
      }
      await this.refreshFlavorBasePrices(trx, categoryId);
      return trx
        .selectFrom('categorySizes')
        .select(['id', 'name', 'slices', 'maxFlavors', 'sortOrder'])
        .where('categoryId', '=', categoryId)
        .orderBy('sortOrder')
        .execute();
    });
  }

  /**
   * Salva a tabela de sabores de uma vez: cria sabores novos, renomeia os existentes
   * e grava o preço de cada tamanho (vazio = não vende nesse tamanho).
   * Sabores que não vierem na lista NÃO são apagados (exclusão é feita produto a produto).
   */
  saveFlavors(user: AuthUser, categoryId: string, dto: SaveFlavorsDto) {
    return this.database.withTenant(user, async (trx) => {
      const cat = await this.assertPizzaCategory(trx, categoryId);
      const sizes = await trx.selectFrom('categorySizes').select(['id', 'name']).where('categoryId', '=', categoryId).execute();
      const sizeIds = new Set(sizes.map((s) => s.id));
      const sizeName = new Map(sizes.map((s) => [s.id, s.name]));
      if (!sizeIds.size) throw new BadRequestException('Cadastre os tamanhos antes dos sabores');

      let sortOrder = await this.nextSortOrder(trx, 'products', cat.storeId, categoryId);
      for (const f of dto.flavors) {
        for (const [sid, price] of Object.entries(f.prices)) {
          if (!sizeIds.has(sid)) throw new BadRequestException('Tamanho inválido na tabela de preços');
          if (price != null && (!Number.isInteger(price) || price < 0)) throw new BadRequestException(`Preço inválido em "${f.name}"`);
        }
        for (const [sid, promo] of Object.entries(f.promoPrices ?? {})) {
          if (promo == null) continue;
          if (!sizeIds.has(sid)) throw new BadRequestException('Tamanho inválido na promoção');
          if (!Number.isInteger(promo) || promo < 0) throw new BadRequestException(`Preço promocional inválido em "${f.name}"`);
          const price = f.prices[sid];
          if (price == null) throw new BadRequestException(`"${f.name}" não é vendido no tamanho ${sizeName.get(sid)}: informe o preço antes da promoção`);
          if (promo >= price) throw new BadRequestException(`A promoção de "${f.name}" (${sizeName.get(sid)}) precisa ser menor que o preço normal`);
        }
        if (f.imageUrl && !isImageRef(f.imageUrl.trim())) throw new BadRequestException(`Foto inválida ou grande demais em "${f.name}"`);
        const valid = Object.values(f.prices).filter((p): p is number => p != null);
        if (!valid.length) throw new BadRequestException(`Informe o preço de pelo menos um tamanho para "${f.name}"`);
        const base = Math.min(...valid); // "a partir de" no catálogo

        let productId = f.id;
        if (productId) {
          const r = await trx
            .updateTable('products')
            .set({
              name: f.name.trim(),
              ...(f.description !== undefined ? { description: f.description?.trim() || null } : {}),
              ...(f.imageUrl !== undefined ? { imageUrl: f.imageUrl?.trim() || null } : {}),
              ...(f.isAvailable !== undefined ? { isAvailable: f.isAvailable } : {}),
              ...(f.saleDays !== undefined ? { saleDays: f.saleDays } : {}),
              priceCents: base,
            })
            .where('id', '=', productId)
            .where('categoryId', '=', categoryId)
            .executeTakeFirst();
          if (!r.numUpdatedRows) throw new BadRequestException(`O sabor "${f.name}" não pertence a esta categoria`);
        } else {
          const p = await trx
            .insertInto('products')
            .values({
              tenantId: user.tenantId,
              storeId: cat.storeId,
              categoryId,
              name: f.name.trim(),
              description: f.description?.trim() || null,
              imageUrl: f.imageUrl?.trim() || null,
              priceCents: base,
              isAvailable: f.isAvailable ?? true,
              saleDays: f.saleDays ?? null,
              sortOrder: sortOrder++,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          productId = p.id;
        }

        // promoção: a enviada; sem o campo (app antigo), mantém a salva enquanto continuar menor que o preço
        const saved = f.promoPrices
          ? null
          : new Map(
              (await trx.selectFrom('productSizePrices').select(['sizeId', 'promoPriceCents']).where('productId', '=', productId).execute()).map((x) => [x.sizeId, x.promoPriceCents]),
            );
        await trx.deleteFrom('productSizePrices').where('productId', '=', productId).execute();
        const rows = Object.entries(f.prices)
          .filter((e): e is [string, number] => e[1] != null)
          .map(([sizeId, priceCents]) => {
            const promo = saved ? (saved.get(sizeId) ?? null) : (f.promoPrices![sizeId] ?? null);
            return { tenantId: user.tenantId, productId: productId!, sizeId, priceCents, promoPriceCents: promo != null && promo < priceCents ? promo : null };
          });
        if (rows.length) await trx.insertInto('productSizePrices').values(rows).execute();
      }
      return { saved: dto.flavors.length };
    });
  }

  /** Bordas/adicionais que valem para todos os sabores da categoria. */
  setCategoryGroups(user: AuthUser, categoryId: string, groupIds: string[]) {
    return this.database.withTenant(user, async (trx) => {
      const cat = await this.assertPizzaCategory(trx, categoryId);
      const unique = [...new Set(groupIds)];
      if (unique.length) {
        const found = await trx.selectFrom('optionGroups').select('id').where('id', 'in', unique).where('storeId', '=', cat.storeId).execute();
        if (found.length !== unique.length) throw new BadRequestException('Grupo de complementos inválido para esta loja');
      }
      await trx.deleteFrom('categoryOptionGroups').where('categoryId', '=', categoryId).execute();
      if (unique.length) {
        await trx
          .insertInto('categoryOptionGroups')
          .values(unique.map((groupId, i) => ({ tenantId: user.tenantId, categoryId, groupId, sortOrder: i })))
          .execute();
      }
      return { groupIds: unique };
    });
  }

  /**
   * Categoria sem tamanhos: liga (ou tira) um grupo de todos os produtos dela de uma vez.
   * Os outros grupos de cada produto ficam como estão.
   */
  setGroupOnCategoryProducts(user: AuthUser, categoryId: string, dto: CategoryProductsGroupDto) {
    return this.database.withTenant(user, async (trx) => {
      const cat = await trx.selectFrom('categories').select(['id', 'storeId', 'kind']).where('id', '=', categoryId).executeTakeFirst();
      if (!cat) throw new NotFoundException('Categoria não encontrada');
      if (cat.kind === 'pizza') throw new BadRequestException('Nesta categoria os complementos são da categoria inteira');
      const group = await trx.selectFrom('optionGroups').select('id').where('id', '=', dto.groupId).where('storeId', '=', cat.storeId).executeTakeFirst();
      if (!group) throw new BadRequestException('Grupo de complementos inválido para esta loja');

      const ids = (await trx.selectFrom('products').select('id').where('categoryId', '=', categoryId).execute()).map((p) => p.id);
      if (!ids.length) return { products: 0 };
      const links = await trx.selectFrom('productOptionGroups').select(['productId', 'groupId', 'sortOrder']).where('productId', 'in', ids).orderBy('sortOrder').execute();
      const byProduct = new Map<string, string[]>(ids.map((id) => [id, []]));
      for (const l of links) byProduct.get(l.productId)!.push(l.groupId);

      const rows: { tenantId: string; productId: string; groupId: string; sortOrder: number }[] = [];
      const changed: string[] = [];
      for (const [productId, current] of byProduct) {
        if (!dto.linked && !current.includes(group.id)) continue;
        if (dto.linked && !dto.first && current.includes(group.id)) continue;
        const others = current.filter((g) => g !== group.id);
        const next = !dto.linked ? others : dto.first ? [group.id, ...others] : [...others, group.id];
        changed.push(productId);
        next.forEach((groupId, i) => rows.push({ tenantId: user.tenantId, productId, groupId, sortOrder: i }));
      }
      if (changed.length) await trx.deleteFrom('productOptionGroups').where('productId', 'in', changed).execute();
      if (rows.length) await trx.insertInto('productOptionGroups').values(rows).execute();
      return { products: changed.length };
    });
  }

  /** Preço das opções (ex.: bordas) por tamanho. Vazio = usa o preço normal da opção. */
  saveOptionSizePrices(user: AuthUser, categoryId: string, dto: SaveOptionSizePricesDto) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertPizzaCategory(trx, categoryId);
      const sizeIds = new Set((await trx.selectFrom('categorySizes').select('id').where('categoryId', '=', categoryId).execute()).map((s) => s.id));
      const groupIds = (await trx.selectFrom('categoryOptionGroups').select('groupId').where('categoryId', '=', categoryId).execute()).map((g) => g.groupId);
      const optionIds = new Set(
        groupIds.length ? (await trx.selectFrom('options').select('id').where('groupId', 'in', groupIds).execute()).map((o) => o.id) : [],
      );
      for (const p of dto.prices) {
        if (!sizeIds.has(p.sizeId)) throw new BadRequestException('Tamanho inválido');
        if (!optionIds.has(p.optionId)) throw new BadRequestException('A opção não pertence aos complementos desta categoria');
        await trx.deleteFrom('optionSizePrices').where('optionId', '=', p.optionId).where('sizeId', '=', p.sizeId).execute();
        if (p.priceCents != null) {
          await trx.insertInto('optionSizePrices').values({ tenantId: user.tenantId, optionId: p.optionId, sizeId: p.sizeId, priceCents: p.priceCents }).execute();
        }
      }
      return { saved: dto.prices.length };
    });
  }

  /** "A partir de" do sabor = menor preço entre os tamanhos (usado no catálogo e nos relatórios). */
  private async refreshFlavorBasePrices(trx: Trx, categoryId: string) {
    await sql`
      UPDATE products p
         SET price_cents = COALESCE((SELECT min(price_cents) FROM product_size_prices x WHERE x.product_id = p.id), p.price_cents)
       WHERE p.category_id = ${categoryId}::uuid`.execute(trx);
  }

  // --------------------------------------------------------------- internos

  private checkPromo(price: number, promo: number | null | undefined) {
    if (promo != null && promo >= price) {
      throw new BadRequestException('O preço promocional deve ser menor que o preço normal');
    }
  }

  private checkGroup(dto: SaveOptionGroupDto) {
    if (dto.maxSelect < dto.minSelect) {
      throw new BadRequestException('O máximo de escolhas não pode ser menor que o mínimo');
    }
    if (dto.options.length === 0) throw new BadRequestException('Cadastre pelo menos uma opção');
    const capacity = dto.options.reduce((sum, o) => sum + (o.maxQuantity ?? 1), 0);
    if (dto.minSelect > capacity) {
      throw new BadRequestException('O mínimo de escolhas é maior do que as opções permitem');
    }
  }

  private async saveOptions(trx: Trx, user: AuthUser, groupId: string, dto: SaveOptionGroupDto) {
    const keepIds = dto.options.filter((o) => o.id).map((o) => o.id!);
    let del = trx.deleteFrom('options').where('groupId', '=', groupId);
    if (keepIds.length) del = del.where('id', 'not in', keepIds);
    await del.execute();

    for (const [i, o] of dto.options.entries()) {
      const values = {
        name: o.name,
        description: o.description ?? null,
        priceCents: o.priceCents,
        maxQuantity: o.maxQuantity ?? 1,
        isAvailable: o.isAvailable ?? true,
        sortOrder: i,
      };
      if (o.id) {
        const res = await trx.updateTable('options').set(values).where('id', '=', o.id).where('groupId', '=', groupId).executeTakeFirst();
        if (!res.numUpdatedRows) throw new BadRequestException(`Opção ${o.id} não pertence a este grupo`);
      } else {
        await trx.insertInto('options').values({ ...values, groupId, tenantId: user.tenantId }).execute();
      }
    }
  }

  private async loadGroups(trx: Trx, storeId: string) {
    const groups = await trx
      .selectFrom('optionGroups as g')
      .select(['g.id', 'g.name', 'g.minSelect', 'g.maxSelect'])
      .select((eb) =>
        eb
          .selectFrom('productOptionGroups as pog')
          .select((eb2) => eb2.fn.countAll<string>().as('c'))
          .whereRef('pog.groupId', '=', 'g.id')
          .as('productCount'),
      )
      .where('g.storeId', '=', storeId)
      .orderBy('g.name')
      .execute();
    if (!groups.length) return [];
    const options = await trx
      .selectFrom('options')
      .select(OPTION_COLUMNS)
      .where(
        'groupId',
        'in',
        groups.map((g) => g.id),
      )
      .orderBy('sortOrder')
      .execute();
    return groups.map((g) => ({
      ...g,
      productCount: Number(g.productCount ?? 0),
      options: options.filter((o) => o.groupId === g.id),
    }));
  }

  private async loadGroup(trx: Trx, id: string) {
    const group = await trx.selectFrom('optionGroups').select(['id', 'name', 'minSelect', 'maxSelect', 'storeId']).where('id', '=', id).executeTakeFirstOrThrow();
    const all = await this.loadGroups(trx, group.storeId);
    return all.find((g) => g.id === id)!;
  }

  private async setProductGroups(trx: Trx, user: AuthUser, productId: string, storeId: string, groupIds: string[]) {
    const unique = [...new Set(groupIds)];
    if (unique.length) {
      const found = await trx.selectFrom('optionGroups').select('id').where('id', 'in', unique).where('storeId', '=', storeId).execute();
      if (found.length !== unique.length) throw new BadRequestException('Grupo de complementos inválido para esta loja');
    }
    await trx.deleteFrom('productOptionGroups').where('productId', '=', productId).execute();
    if (unique.length) {
      await trx
        .insertInto('productOptionGroups')
        .values(unique.map((groupId, i) => ({ productId, groupId, sortOrder: i, tenantId: user.tenantId })))
        .execute();
    }
    return unique;
  }

  private async assertStore(trx: Trx, storeId: string) {
    const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');
  }

  private async assertCategoryInStore(trx: Trx, categoryId: string, storeId: string) {
    const cat = await trx.selectFrom('categories').select('id').where('id', '=', categoryId).where('storeId', '=', storeId).executeTakeFirst();
    if (!cat) throw new BadRequestException('Categoria inválida para esta loja');
  }

  private async nextSortOrder(trx: Trx, table: 'categories' | 'products', storeId: string, categoryId?: string) {
    let q = trx
      .selectFrom(table)
      .select((eb) => eb.fn.max<number>('sortOrder').as('max'))
      .where('storeId', '=', storeId);
    if (categoryId) q = q.where('categoryId' as never, '=', categoryId as never);
    const row = await q.executeTakeFirst();
    return (row?.max ?? -1) + 1;
  }
}
