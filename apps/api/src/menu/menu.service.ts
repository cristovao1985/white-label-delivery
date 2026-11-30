import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import {
  CreateCategoryDto,
  CreateProductDto,
  SaveOptionGroupDto,
  UpdateCategoryDto,
  UpdateProductDto,
} from './menu.dto';

const CATEGORY_COLUMNS = ['id', 'name', 'description', 'sortOrder', 'isActive'] as const;
const PRODUCT_COLUMNS = [
  'id',
  'categoryId',
  'name',
  'description',
  'imageUrl',
  'priceCents',
  'promoPriceCents',
  'sku',
  'serves',
  'showInCatalog',
  'isAvailable',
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
      const [categories, products, links, optionGroups] = await Promise.all([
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
      ]);

      const groupIdsByProduct = new Map<string, string[]>();
      for (const l of links) groupIdsByProduct.set(l.productId, [...(groupIdsByProduct.get(l.productId) ?? []), l.groupId]);

      return {
        categories: categories.map((c) => ({
          ...c,
          products: products
            .filter((p) => p.categoryId === c.id)
            .map((p) => ({ ...p, optionGroupIds: groupIdsByProduct.get(p.id) ?? [] })),
        })),
        optionGroups,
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
      if (data.categoryId && data.categoryId !== current.categoryId) {
        await this.assertCategoryInStore(trx, data.categoryId, current.storeId);
        // ao mudar de categoria, vai para o fim da nova
        patch.sortOrder = await this.nextSortOrder(trx, 'products', current.storeId, data.categoryId);
      }

      const product = Object.keys(patch).length
        ? await trx.updateTable('products').set(patch).where('id', '=', id).returning(PRODUCT_COLUMNS).executeTakeFirstOrThrow()
        : await trx.selectFrom('products').select(PRODUCT_COLUMNS).where('id', '=', id).executeTakeFirstOrThrow();

      const groupIds =
        optionGroupIds !== undefined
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
