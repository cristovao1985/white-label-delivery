import { Injectable, NotFoundException } from '@nestjs/common';
import type { AuthUser } from '../common/auth-user';
import { isImageRef } from '../common/image-ref';
import { DatabaseService, Trx } from '../db/database.service';
import { ImportMenuDto } from './menu.dto';

export interface ImportMessage {
  line: number;
  message: string;
}

export interface ImportSummary {
  /** true: gravado; false: só a conferência (ou havia erros e nada foi gravado) */
  applied: boolean;
  categoriesCreated: string[];
  productsCreated: number;
  productsUpdated: number;
  sizesCreated: number;
  groupsCreated: string[];
  optionsSaved: number;
  neighborhoodsCreated: number;
  neighborhoodsUpdated: number;
  errors: ImportMessage[];
  warnings: ImportMessage[];
}

/** Desfaz a transação da conferência (ou da importação com erros) levando o resumo junto. */
class Rollback extends Error {
  constructor(readonly summary: ImportSummary) {
    super('rollback');
  }
}

/** Compara nomes sem diferenciar maiúsculas e espaços repetidos. */
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

interface CatInfo {
  id: string;
  kind: 'standard' | 'pizza';
  name: string;
  nextSort: number;
}
interface ProdInfo {
  id: string;
  categoryId: string;
}

/**
 * Importação do cardápio por planilha (lojas vindo de outras plataformas, ou copiar o cardápio de uma loja para outra).
 * Adiciona e atualiza; nunca apaga. Produto igual = mesmo código (SKU) ou mesmo nome na mesma categoria.
 * Tudo numa transação: com algum erro, nada é gravado.
 */
@Injectable()
export class MenuImportService {
  constructor(private readonly database: DatabaseService) {}

  async import(user: AuthUser, storeId: string, dto: ImportMenuDto): Promise<ImportSummary> {
    try {
      return await this.database.withTenant(user, async (trx) => {
        const summary = await this.run(trx, user, storeId, dto);
        if (dto.dryRun || summary.errors.length) throw new Rollback(summary);
        return { ...summary, applied: true };
      });
    } catch (e) {
      if (e instanceof Rollback) return { ...e.summary, applied: false };
      throw e;
    }
  }

  private async run(trx: Trx, user: AuthUser, storeId: string, dto: ImportMenuDto): Promise<ImportSummary> {
    const rows = dto.rows;
    const store = await trx.selectFrom('stores').select(['id', 'city']).where('id', '=', storeId).executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');

    const s: ImportSummary = { applied: false, categoriesCreated: [], productsCreated: 0, productsUpdated: 0, sizesCreated: 0, groupsCreated: [], optionsSaved: 0, neighborhoodsCreated: 0, neighborhoodsUpdated: 0, errors: [], warnings: [] };
    const tenantId = user.tenantId;

    const [cats, prods, groups, prodSorts] = await Promise.all([
      trx.selectFrom('categories').select(['id', 'name', 'kind', 'sortOrder']).where('storeId', '=', storeId).execute(),
      trx.selectFrom('products').select(['id', 'categoryId', 'name', 'sku']).where('storeId', '=', storeId).execute(),
      trx.selectFrom('optionGroups').select(['id', 'name']).where('storeId', '=', storeId).execute(),
      trx
        .selectFrom('products')
        .select(['categoryId', (eb) => eb.fn.max<number>('sortOrder').as('max')])
        .where('storeId', '=', storeId)
        .groupBy('categoryId')
        .execute(),
    ]);
    const prodNext = new Map(prodSorts.map((r) => [r.categoryId, (r.max ?? -1) + 1]));
    const catByName = new Map<string, CatInfo>(cats.map((c) => [key(c.name), { id: c.id, kind: c.kind as CatInfo['kind'], name: c.name, nextSort: prodNext.get(c.id) ?? 0 }]));
    let catSort = Math.max(-1, ...cats.map((c) => c.sortOrder)) + 1;
    const prodBySku = new Map<string, ProdInfo>();
    const prodByName = new Map<string, ProdInfo>(); // categoria|nome
    for (const p of prods) {
      if (p.sku?.trim()) prodBySku.set(key(p.sku), { id: p.id, categoryId: p.categoryId });
      prodByName.set(`${p.categoryId}|${key(p.name)}`, { id: p.id, categoryId: p.categoryId });
    }
    const groupByName = new Map(groups.map((g) => [key(g.name), g.id]));
    /** preços por tamanho das opções de cada grupo importado: grupo -> opção -> [{size, priceCents}] */
    const optionSizePrices = new Map<string, { optionId: string; sizePrices: { size: string; priceCents: number }[] }[]>();

    // ---- grupos de complementos (de outra plataforma): cria o que falta, atualiza opções com o mesmo nome
    for (const g of dto.groups ?? []) {
      if (g.minSelect > g.maxSelect) {
        s.errors.push({ line: 0, message: `Grupo "${g.name}": o mínimo é maior que o máximo` });
        continue;
      }
      let groupId = groupByName.get(key(g.name));
      if (!groupId) {
        const created = await trx
          .insertInto('optionGroups')
          .values({ tenantId, storeId, name: g.name.trim(), minSelect: g.minSelect, maxSelect: g.maxSelect })
          .returning('id')
          .executeTakeFirstOrThrow();
        groupId = created.id;
        groupByName.set(key(g.name), groupId);
        s.groupsCreated.push(g.name.trim());
      }
      const existing = await trx.selectFrom('options').select(['id', 'name', 'sortOrder']).where('groupId', '=', groupId).execute();
      const optByName = new Map(existing.map((o) => [key(o.name), o.id]));
      let sort = Math.max(-1, ...existing.map((o) => o.sortOrder)) + 1;
      const withSizes: { optionId: string; sizePrices: { size: string; priceCents: number }[] }[] = [];
      for (const o of g.options) {
        const values = {
          name: o.name.trim(),
          description: o.description?.trim() || null,
          priceCents: o.priceCents,
          isAvailable: o.isAvailable ?? true,
          ...(o.maxQuantity ? { maxQuantity: o.maxQuantity } : {}),
        };
        let optionId = optByName.get(key(o.name));
        if (optionId) await trx.updateTable('options').set(values).where('id', '=', optionId).execute();
        else {
          optionId = (await trx.insertInto('options').values({ ...values, tenantId, groupId, sortOrder: sort++ }).returning('id').executeTakeFirstOrThrow()).id;
          optByName.set(key(o.name), optionId);
        }
        s.optionsSaved++;
        if (o.sizePrices?.length) withSizes.push({ optionId, sizePrices: o.sizePrices });
      }
      optionSizePrices.set(groupId, withSizes);
    }
    const sizeCache = new Map<string, Map<string, string>>(); // categoria -> nome do tamanho -> id
    const sizeNext = new Map<string, number>();

    const err = (line: number, message: string) => s.errors.push({ line, message });
    const warn = (line: number, message: string) => s.warnings.push({ line, message });

    // kind de cada categoria nova = o da primeira linha dela
    const pendingKind = new Map<string, CatInfo['kind']>();

    for (const r of rows) {
      const isPizza = !!r.sizePrices?.length;
      const kind: CatInfo['kind'] = isPizza ? 'pizza' : 'standard';
      const catKey = key(r.category);
      const existing = catByName.get(catKey);
      const catKind = existing?.kind ?? pendingKind.get(catKey) ?? kind;
      if (!existing && !pendingKind.has(catKey)) pendingKind.set(catKey, kind);

      // ---- conferência da linha
      if (catKind !== kind) {
        err(
          r.line,
          catKind === 'pizza'
            ? `"${r.category}" tem tamanhos: informe os preços por tamanho de "${r.name}"`
            : `"${r.category}" não tem tamanhos: informe só o preço de "${r.name}"`,
        );
        continue;
      }
      if (!isPizza && r.promoPriceCents != null && r.priceCents != null && r.promoPriceCents >= r.priceCents) {
        err(r.line, `Preço promocional de "${r.name}" precisa ser menor que o preço`);
        continue;
      }
      const sizeNames = (r.sizePrices ?? []).map((sp) => key(sp.size));
      if (new Set(sizeNames).size !== sizeNames.length) {
        err(r.line, `Tamanho repetido em "${r.name}"`);
        continue;
      }
      let imageUrl: string | undefined;
      if (r.imageUrl?.trim()) {
        if (/^https?:\/\//i.test(r.imageUrl.trim()) && isImageRef(r.imageUrl.trim())) imageUrl = r.imageUrl.trim();
        else warn(r.line, `Foto de "${r.name}" ignorada: use um link que comece com https://`);
      }

      // ---- categoria
      let cat = catByName.get(catKey);
      if (!cat) {
        const c = await trx
          .insertInto('categories')
          .values({ tenantId, storeId, name: r.category.trim(), kind, sortOrder: catSort++ })
          .returning(['id', 'name'])
          .executeTakeFirstOrThrow();
        cat = { id: c.id, kind, name: c.name, nextSort: 0 };
        catByName.set(catKey, cat);
        s.categoriesCreated.push(c.name);
      }

      // ---- produto: mesmo código ou mesmo nome na categoria
      const skuKey = r.sku?.trim() ? key(r.sku) : null;
      let found = (skuKey && prodBySku.get(skuKey)) || prodByName.get(`${cat.id}|${key(r.name)}`);
      if (found && found.categoryId !== cat.id) {
        const from = [...catByName.values()].find((c) => c.id === found!.categoryId);
        if (from && from.kind !== cat.kind) {
          err(r.line, `O código ${r.sku} já é de um item em "${from.name}", que tem outro tipo de preço`);
          continue;
        }
      }

      const base = isPizza ? Math.min(...r.sizePrices!.map((sp) => sp.priceCents)) : r.priceCents;
      const common = {
        name: r.name.trim(),
        ...(r.description !== undefined ? { description: r.description.trim() || null } : {}),
        ...(imageUrl ? { imageUrl } : {}),
        ...(r.sku !== undefined ? { sku: r.sku.trim() || null } : {}),
        ...(r.serves !== undefined ? { serves: r.serves } : {}),
        ...(r.isAvailable !== undefined ? { isAvailable: r.isAvailable } : {}),
        ...(r.saleDays !== undefined ? { saleDays: r.saleDays } : {}),
        ...(r.showInCatalog !== undefined ? { showInCatalog: r.showInCatalog } : {}),
        ...(r.badge !== undefined ? { badge: r.badge } : {}),
        ...(!isPizza && r.promoPriceCents !== undefined ? { promoPriceCents: r.promoPriceCents } : {}),
      };

      let productId: string;
      if (found) {
        await trx
          .updateTable('products')
          .set({ ...common, categoryId: cat.id, ...(base != null ? { priceCents: base } : {}) })
          .where('id', '=', found.id)
          .execute();
        productId = found.id;
        if (found.categoryId !== cat.id) prodByName.set(`${cat.id}|${key(r.name)}`, { id: productId, categoryId: cat.id });
        found = { id: productId, categoryId: cat.id };
        s.productsUpdated++;
      } else {
        if (base == null) {
          err(r.line, `Informe o preço de "${r.name}"`);
          continue;
        }
        const p = await trx
          .insertInto('products')
          .values({ tenantId, storeId, categoryId: cat.id, priceCents: base, sortOrder: cat.nextSort++, ...common })
          .returning('id')
          .executeTakeFirstOrThrow();
        productId = p.id;
        s.productsCreated++;
      }
      prodByName.set(`${cat.id}|${key(r.name)}`, { id: productId, categoryId: cat.id });
      if (skuKey) prodBySku.set(skuKey, { id: productId, categoryId: cat.id });

      // ---- preços por tamanho (pizza, açaí...)
      if (isPizza) {
        let sizes = sizeCache.get(cat.id);
        if (!sizes) {
          const rowsS = await trx.selectFrom('categorySizes').select(['id', 'name', 'sortOrder']).where('categoryId', '=', cat.id).execute();
          sizes = new Map(rowsS.map((x) => [key(x.name), x.id]));
          sizeCache.set(cat.id, sizes);
          sizeNext.set(cat.id, Math.max(-1, ...rowsS.map((x) => x.sortOrder)) + 1);
        }
        const prices: { tenantId: string; productId: string; sizeId: string; priceCents: number }[] = [];
        for (const sp of r.sizePrices!) {
          let sizeId = sizes.get(key(sp.size));
          if (!sizeId) {
            const n = sizeNext.get(cat.id) ?? 0;
            sizeNext.set(cat.id, n + 1);
            const created = await trx
              .insertInto('categorySizes')
              .values({ tenantId, categoryId: cat.id, name: sp.size.trim(), maxFlavors: sp.maxFlavors ?? 2, sortOrder: n })
              .returning('id')
              .executeTakeFirstOrThrow();
            sizeId = created.id;
            sizes.set(key(sp.size), sizeId);
            s.sizesCreated++;
          }
          prices.push({ tenantId, productId, sizeId, priceCents: sp.priceCents });
        }
        await trx.deleteFrom('productSizePrices').where('productId', '=', productId).execute();
        await trx.insertInto('productSizePrices').values(prices).execute();
        if (r.optionGroups?.length) warn(r.line, `Complementos de "${r.category}" (bordas, adicionais) são escolhidos na categoria, não em cada sabor`);
      } else if (r.optionGroups !== undefined) {
        // ---- complementos (grupos que já existem na loja)
        const ids: string[] = [];
        for (const g of r.optionGroups.map((x) => x.trim()).filter(Boolean)) {
          const id = groupByName.get(key(g));
          if (id) ids.push(id);
          else warn(r.line, `Grupo de complementos "${g}" não existe nesta loja: crie em Complementos e importe de novo`);
        }
        const unique = [...new Set(ids)];
        await trx.deleteFrom('productOptionGroups').where('productId', '=', productId).execute();
        if (unique.length) {
          await trx
            .insertInto('productOptionGroups')
            .values(unique.map((groupId, i) => ({ tenantId, productId, groupId, sortOrder: i })))
            .execute();
        }
      }
    }

    // ---- bordas/massas/adicionais da categoria de pizza (com preço por tamanho)
    for (const cg of dto.categoryGroups ?? []) {
      const cat = catByName.get(key(cg.category));
      if (!cat) {
        s.warnings.push({ line: 0, message: `Categoria "${cg.category}" não encontrada para ligar os complementos` });
        continue;
      }
      const ids = cg.groups.map((n) => groupByName.get(key(n))).filter((x): x is string => !!x);
      if (cat.kind !== 'pizza') {
        s.warnings.push({ line: 0, message: `"${cg.category}" não tem tamanhos: complementos da categoria ignorados` });
        continue;
      }
      await trx.deleteFrom('categoryOptionGroups').where('categoryId', '=', cat.id).execute();
      if (ids.length) {
        await trx
          .insertInto('categoryOptionGroups')
          .values([...new Set(ids)].map((groupId, i) => ({ tenantId, categoryId: cat.id, groupId, sortOrder: i })))
          .execute();
      }
      const sizes = new Map(
        (await trx.selectFrom('categorySizes').select(['id', 'name']).where('categoryId', '=', cat.id).execute()).map((x) => [key(x.name), x.id]),
      );
      for (const gid of ids) {
        for (const o of optionSizePrices.get(gid) ?? []) {
          for (const sp of o.sizePrices) {
            const sizeId = sizes.get(key(sp.size));
            if (!sizeId) continue;
            await trx.deleteFrom('optionSizePrices').where('optionId', '=', o.optionId).where('sizeId', '=', sizeId).execute();
            await trx.insertInto('optionSizePrices').values({ tenantId, optionId: o.optionId, sizeId, priceCents: sp.priceCents }).execute();
          }
        }
      }
    }

    // ---- bairros de entrega (na cidade da loja): mesmo nome = atualiza a taxa
    if (dto.neighborhoods?.length) {
      const current = await trx.selectFrom('deliveryNeighborhoods').select(['id', 'name', 'city']).where('storeId', '=', storeId).execute();
      const byName = new Map(current.filter((n) => key(n.city) === key(store.city)).map((n) => [key(n.name), n.id]));
      for (const n of dto.neighborhoods) {
        const id = byName.get(key(n.name));
        if (id) {
          await trx.updateTable('deliveryNeighborhoods').set({ feeCents: n.feeCents, isActive: true }).where('id', '=', id).execute();
          s.neighborhoodsUpdated++;
        } else {
          const c = await trx
            .insertInto('deliveryNeighborhoods')
            .values({ tenantId, storeId, name: n.name.trim(), city: store.city, feeCents: n.feeCents })
            .returning('id')
            .executeTakeFirstOrThrow();
          byName.set(key(n.name), c.id);
          s.neighborhoodsCreated++;
        }
      }
    }
    return s;
  }
}
