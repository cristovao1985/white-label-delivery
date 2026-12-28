import type { SheetRow } from './menu-sheet';

/**
 * Cardápio exportado de outras plataformas (o JSON do cardápio digital) → o formato da importação.
 * Suportados: Sisfood, Anota AI, Cardápio Web (lista de categorias com itens e add_ons), lista de itens com complementos (menu_items/addon_groups)
 * e, como último recurso, qualquer lista simples de produtos com nome e preço. O resultado passa pela mesma conferência da planilha antes de gravar.
 */

export interface ImportGroup {
  name: string;
  minSelect: number;
  maxSelect: number;
  options: {
    name: string;
    description?: string;
    priceCents: number;
    isAvailable?: boolean;
    /** quantas vezes a mesma opção pode ser escolhida (ex.: 2× bacon) */
    maxQuantity?: number;
    sizePrices?: { size: string; priceCents: number }[];
  }[];
}

export interface PlatformImport {
  platform: string;
  rows: SheetRow[];
  groups: ImportGroup[];
  categoryGroups: { category: string; groups: string[] }[];
  neighborhoods: { name: string; feeCents: number }[];
  /** o que veio no arquivo e não é importado */
  notes: string[];
}

/* eslint-disable @typescript-eslint/no-explicit-any -- JSON de terceiros, lido com cuidado campo a campo */

const cents = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};
/** dias de venda (0 = domingo … 6 = sábado): só nos cardápios que nós montamos, no campo "sale_days" */
const saleDaysOf = (it: any) => (Array.isArray(it.sale_days) && it.sale_days.every((d: unknown) => Number.isInteger(d) && Number(d) >= 0 && Number(d) <= 6) ? { saleDays: it.sale_days as number[] } : {});
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
/** Nome com a primeira letra maiúscula quando vem TUDO EM MAIÚSCULAS ("A BRASILEIRA" → "A Brasileira"). */
const tidy = (v: unknown, max: number) => {
  const t = text(v, max).replace(/\s+/g, ' ');
  if (t.length > 3 && t === t.toUpperCase() && /[A-ZÀ-Ú]/.test(t)) {
    return t.toLocaleLowerCase('pt-BR').replace(/(^|[\s(/-])(\p{L})/gu, (_, a: string, b: string) => a + b.toLocaleUpperCase('pt-BR'));
  }
  return t;
};
const httpsUrl = (v: unknown) => (typeof v === 'string' && /^https?:\/\/\S+$/i.test(v) ? v : undefined);

/** Detecta a plataforma pelo formato do arquivo. */
export function readPlatformJson(raw: string): PlatformImport {
  let json: any;
  try {
    json = JSON.parse(raw.replace(/^﻿/, ''));
  } catch {
    throw new Error('O arquivo não é um JSON válido.');
  }
  if (json?.menu?.products && json?.company) return fromSisfood(json);
  // Anota AI: com a camada "data" em volta ou direto { establishment, menu }
  const anota = json?.data ?? json;
  if (Array.isArray(anota?.menu?.menu) && anota?.establishment) return fromAnotaAi(anota);
  // lista de categorias com os produtos dentro (Cardápio Web e parecidos)
  const cats = Array.isArray(json) ? json : Array.isArray(json?.categories) ? json.categories : null;
  if (cats?.length && cats.every((c: any) => c && typeof c.name === 'string' && Array.isArray(c.items))) return withNeighborhoods(fromCategoryList(cats), json);
  // produtos numa lista e categorias noutra, ligados por category_id
  if (Array.isArray(json?.products) && Array.isArray(json?.categories) && json.products.some((p: any) => p?.category_id != null)) {
    return withNeighborhoods(fromProductsAndCategories(json), json);
  }
  const list = findItemList(json);
  if (list?.some((it) => Array.isArray(it?.menu_item_addons) || typeof it?.categories?.slug === 'string')) return withNeighborhoods(fromMenuItems(list), json);
  if (list) return withNeighborhoods(fromGenericList(list), json);
  throw new Error(
    'Não reconhecemos este arquivo. Importamos o cardápio do Sisfood, do Anota AI, listas de produtos em JSON (com nome e preço) ou a planilha CSV no nosso modelo.',
  );
}

/**
 * Bairros com a taxa numa lista no topo do arquivo ("neighborhoods" ou "bairros"; nome + fee/taxa/price/valor, em reais).
 * Vale para os formatos que não trazem bairros (lista de categorias, lista de produtos). Nome repetido fica uma vez só.
 */
function withNeighborhoods(r: PlatformImport, json: any): PlatformImport {
  const list = !Array.isArray(json) && (Array.isArray(json?.neighborhoods) ? json.neighborhoods : Array.isArray(json?.bairros) ? json.bairros : null);
  if (!list || r.neighborhoods.length) return r;
  const seen = new Set<string>();
  const neighborhoods: PlatformImport['neighborhoods'] = [];
  for (const n of list) {
    const name = tidy(n?.name ?? n?.nome, 120);
    const fee = cents(n?.fee ?? n?.taxa ?? n?.price ?? n?.valor ?? 0);
    if (!name || fee == null || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    neighborhoods.push({ name, feeCents: fee });
  }
  return { ...r, neighborhoods };
}

// ------------------------------------------------------------------ Sisfood

function fromSisfood(j: any): PlatformImport {
  const notes: string[] = [];
  const catOrder = new Map<number, number>((j.menu.products_categories ?? []).map((c: any, i: number) => [c.code, i]));
  const products = [...(j.menu.products as any[])].sort((a, b) => (catOrder.get(a.category) ?? 999) - (catOrder.get(b.category) ?? 999));
  const rows: SheetRow[] = [];
  let line = 1;
  for (const p of products) {
    line++;
    const price = cents(p.price);
    const old = cents(p.price_old);
    if (price == null || !text(p.name, 120)) continue;
    const image = typeof p.image === 'string' && p.image ? encodeURI(`https://sisfood.com.br/uploads/${p.image}`) : undefined;
    rows.push({
      line,
      category: tidy(p.category_name, 80) || 'Outros',
      name: tidy(p.name, 120),
      description: text(p.ingredients, 1000),
      // price_old é o "de" riscado: vira preço normal e o atual vira promoção
      priceCents: old && old > price ? old : price,
      promoPriceCents: old && old > price ? price : null,
      sku: p.code != null ? String(p.code) : undefined,
      imageUrl: image,
    });
  }
  if ((j.menu.pizza_size ?? []).length) notes.push('As pizzas deste arquivo não foram importadas: cadastre os tamanhos e sabores no Cardápio.');
  if ((j.menu.combo ?? []).length) notes.push('Combos não são importados.');
  const neighborhoods = (j.neighborhood ?? [])
    .map((n: any) => ({ name: tidy(n.name, 120), feeCents: cents(n.price) ?? 0 }))
    .filter((n: { name: string }) => n.name);
  return { platform: 'Sisfood', rows, groups: [], categoryGroups: [], neighborhoods, notes };
}

// ------------------------------------------------------------------ Anota AI

function fromAnotaAi(d: any): PlatformImport {
  const notes: string[] = [];
  const aux = new Map<string, any>();
  for (const c of d.menu.menu_aux ?? []) {
    aux.set(c._id, c);
    if (c.category_id) aux.set(c.category_id, c);
  }
  const rows: SheetRow[] = [];
  const groups = new Map<string, ImportGroup>();
  const categoryGroups: PlatformImport['categoryGroups'] = [];
  let line = 1;

  /** nomes já usados (sem diferenciar maiúsculas): grupos diferentes com o mesmo nome ganham a categoria no nome */
  const usedNames = new Set<string>();
  /**
   * Grupo de complementos. key identifica o grupo de origem: o mesmo grupo nos vários tamanhos da pizza
   * ("Borda Grande", "Borda Média" → "Borda") vira um só; grupos diferentes com o mesmo nome continuam separados.
   */
  const addGroup = (key: string, label: string, context: string, step: any, options: any[], size?: string) => {
    let g = groups.get(key);
    if (!g) {
      let name = label;
      if (usedNames.has(name.toLowerCase())) name = `${label} (${context})`.slice(0, 80);
      for (let i = 2; usedNames.has(name.toLowerCase()); i++) name = `${label} ${i}`;
      usedNames.add(name.toLowerCase());
      g = { name, minSelect: Math.max(0, Number(step.min) || 0), maxSelect: Math.max(1, Number(step.max) || 1), options: [] };
      groups.set(key, g);
    }
    for (const o of options) {
      const oname = tidy(o.title, 120);
      const price = cents(o.price) ?? 0;
      if (!oname) continue;
      let opt = g.options.find((x) => x.name.toLowerCase() === oname.toLowerCase());
      if (!opt) {
        opt = { name: oname, description: text(o.description, 300) || undefined, priceCents: price, isAvailable: !o.out };
        g.options.push(opt);
      }
      if (size) {
        (opt.sizePrices ??= []).push({ size, priceCents: price });
        opt.priceCents = Math.min(opt.priceCents, price);
      }
    }
    return g.name;
  };

  for (const c of d.menu.menu ?? []) {
    const category = tidy(c.title, 80) || 'Outros';
    if (c.category_type === 'pizza') {
      // cada item é um tamanho; o 1º passo com vários sabores é a lista de sabores (preço por tamanho)
      const flavors = new Map<string, SheetRow>();
      const catGroups = new Set<string>();
      for (const sizeItem of c.itens ?? []) {
        const size = tidy(sizeItem.title, 40);
        if (!size) continue;
        const steps: any[] = sizeItem.next_steps ?? [];
        const flavorStep = steps.find((s) => s.price_model === 2) ?? steps[0];
        // o máximo do passo dos sabores é quantos cabem no tamanho (1 = não divide)
        const max = Math.trunc(Number(flavorStep?.max));
        const maxFlavors = max >= 1 ? Math.min(max, 4) : undefined;
        for (const step of steps) {
          const ac = aux.get(step.category);
          if (!ac) continue;
          if (step === flavorStep) {
            for (const f of ac.itens ?? []) {
              const name = tidy(f.title, 120);
              const price = cents(f.price);
              if (!name || price == null) continue;
              let row = flavors.get(name.toLowerCase());
              if (!row) {
                row = { line: ++line, category, name, description: text(f.description, 1000), imageUrl: httpsUrl(f.image), sizePrices: [], isAvailable: !f.out, ...saleDaysOf(f) };
                flavors.set(name.toLowerCase(), row);
              }
              row.sizePrices!.push({ size, priceCents: price, ...(maxFlavors ? { maxFlavors } : {}) });
              if (!f.out) row.isAvailable = true;
            }
          } else {
            const base = tidy(ac.title, 80).replace(new RegExp(`\\s*${size.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '').trim() || tidy(ac.title, 80);
            catGroups.add(addGroup(`pizza|${category}|${base.toLowerCase()}`, base, category, step, ac.itens ?? [], size));
          }
        }
      }
      rows.push(...flavors.values());
      if (catGroups.size) categoryGroups.push({ category, groups: [...catGroups] });
      continue;
    }
    for (const it of c.itens ?? []) {
      const name = tidy(it.title, 120);
      const price = cents(it.price);
      if (!name || price == null) continue;
      const base = cents(it.price_base);
      const itemGroups: string[] = [];
      for (const step of it.next_steps ?? []) {
        const ac = aux.get(step.category);
        if (ac) itemGroups.push(addGroup(ac._id, tidy(ac.title, 80), category, step, ac.itens ?? []));
      }
      rows.push({
        line: ++line,
        category,
        name,
        description: text(it.description, 1000),
        priceCents: base && base > price ? base : price,
        promoPriceCents: base && base > price ? price : null,
        imageUrl: httpsUrl(it.image),
        isAvailable: !it.out,
        ...saleDaysOf(it),
        ...(itemGroups.length ? { optionGroups: itemGroups } : {}),
      });
    }
  }

  const regions: any[] = d.establishment?.units?.[0]?.regions ?? [];
  const neighborhoods = regions.filter((r) => r.active !== false).map((r) => ({ name: tidy(r.name, 120), feeCents: cents(r.price) ?? 0 })).filter((n) => n.name);
  if (regions.some((r) => /\//.test(r.name ?? ''))) notes.push('Algumas regiões de entrega juntam vários bairros num nome só: confira em Lojas > Bairros depois de importar.');
  return { platform: 'Anota AI', rows, groups: [...groups.values()], categoryGroups, neighborhoods, notes };
}

// ------------------------------------------------------- listas de itens

const NAME_KEYS = ['name', 'nome', 'title', 'titulo', 'título', 'produto'];
const PRICE_KEYS = ['price', 'preco', 'preço', 'valor', 'value', 'price_cents'];
const pick = (o: any, keys: string[]) => {
  for (const k of keys) if (o?.[k] != null && o[k] !== '') return o[k];
  return undefined;
};
const looksLikeItem = (o: any) => o && typeof o === 'object' && typeof pick(o, NAME_KEYS) === 'string' && pick(o, PRICE_KEYS) != null;

/** A lista de produtos: o próprio arquivo ou a primeira lista dentro dele (items, produtos, data…). */
function findItemList(json: any, depth = 0): any[] | null {
  if (Array.isArray(json)) return json.filter(looksLikeItem).length >= Math.max(1, json.length / 2) ? json : null;
  if (!json || typeof json !== 'object' || depth > 2) return null;
  for (const v of Object.values(json)) {
    const found = findItemList(v, depth + 1);
    if (found) return found;
  }
  return null;
}

/** "bolo-de-pote" → "Bolo de pote" */
const fromSlug = (slug: string) => {
  const t = slug.replace(/[-_]+/g, ' ').trim();
  return t ? t[0].toLocaleUpperCase('pt-BR') + t.slice(1) : '';
};

const categoryOf = (it: any): string => {
  const c = it.category ?? it.categoria ?? it.categories ?? it.category_name ?? it.categoria_nome;
  if (typeof c === 'string') return tidy(c, 80);
  if (c && typeof c === 'object') return tidy(c.name ?? c.nome ?? c.title, 80) || fromSlug(text(c.slug, 80));
  return '';
};

/** Remove produto repetido (mesmo nome na mesma categoria) e avisa. */
function dedupe(rows: SheetRow[], notes: string[]) {
  const seen = new Set<string>();
  const out: SheetRow[] = [];
  const dup: string[] = [];
  for (const r of rows) {
    const key = `${r.category.toLowerCase()}|${r.name.toLowerCase()}`;
    if (seen.has(key)) dup.push(r.name);
    else {
      seen.add(key);
      out.push(r);
    }
  }
  if (dup.length) notes.push(`Produtos repetidos no arquivo entraram uma vez só: ${[...new Set(dup)].join(', ')}.`);
  return out;
}

/**
 * Lista de itens com categoria por slug e complementos em menu_item_addons → addons → addon_groups
 * (cardápios digitais feitos sobre Supabase).
 */
function fromMenuItems(list: any[]): PlatformImport {
  const notes: string[] = [];
  const items = [...list].filter(looksLikeItem).sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
  // categorias na ordem do primeiro item de cada uma
  const catOrder = new Map<string, number>();
  for (const it of items) {
    const c = categoryOf(it) || 'Outros';
    if (!catOrder.has(c)) catOrder.set(c, catOrder.size);
  }

  const groups = new Map<string, ImportGroup & { order: number }>();
  const usedNames = new Set<string>();
  const rows: SheetRow[] = [];
  let line = 1;
  let skippedGroups = 0;
  for (const it of items) {
    const name = tidy(pick(it, NAME_KEYS), 120);
    const price = cents(pick(it, PRICE_KEYS));
    if (!name || price == null) continue;
    const category = categoryOf(it) || 'Outros';

    // complementos do item, agrupados pelo grupo de origem
    const itemGroups = new Map<string, number>();
    const links = [...(it.menu_item_addons ?? [])].sort((a: any, b: any) => (Number(a?.addons?.sort_order) || 0) - (Number(b?.addons?.sort_order) || 0));
    for (const link of links) {
      const a = link?.addons;
      const g = a?.addon_groups;
      if (!a || !g?.id) continue;
      if (g.is_active === false) {
        skippedGroups++;
        continue;
      }
      let group = groups.get(g.id);
      if (!group) {
        const label = tidy(g.name, 80) || 'Complementos';
        let gname = label;
        if (usedNames.has(gname.toLowerCase())) gname = `${label} (${category})`.slice(0, 80);
        for (let i = 2; usedNames.has(gname.toLowerCase()); i++) gname = `${label} ${i}`;
        usedNames.add(gname.toLowerCase());
        const max = Math.max(1, Number(g.max_select) || 1);
        group = { name: gname, minSelect: Math.min(max, Math.max(0, Number(g.min_select) || 0)), maxSelect: max, options: [], order: Number(g.sort_order) || 0 };
        groups.set(g.id, group);
      }
      const oname = tidy(a.name, 120);
      if (oname && !group.options.some((o) => o.name.toLowerCase() === oname.toLowerCase())) {
        group.options.push({ name: oname, priceCents: cents(a.price) ?? 0, isAvailable: a.is_active !== false });
      }
      itemGroups.set(group.name, group.order);
    }

    rows.push({
      line: ++line,
      category,
      name,
      description: text(it.description ?? it.descricao, 1000),
      priceCents: price,
      imageUrl: httpsUrl(it.image_url ?? it.image ?? it.imagem ?? it.foto),
      isAvailable: !it.is_sold_out && it.is_active !== false,
      ...(tidy(it.badge_text ?? it.tag, 20) ? { badge: tidy(it.badge_text ?? it.tag, 20) } : {}),
      ...(itemGroups.size ? { optionGroups: [...itemGroups].sort((x, y) => x[1] - y[1]).map(([n]) => n) } : {}),
    });
  }
  rows.sort((a, b) => (catOrder.get(a.category) ?? 999) - (catOrder.get(b.category) ?? 999));
  if (skippedGroups) notes.push('Complementos de grupos desativados não foram importados.');
  return {
    platform: 'cardápio digital (lista de itens)',
    rows: dedupe(rows, notes),
    groups: [...groups.values()].map((g) => ({ name: g.name, minSelect: g.minSelect, maxSelect: g.maxSelect, options: g.options })),
    categoryGroups: [],
    neighborhoods: [],
    notes,
  };
}

/** Qualquer lista simples: nome, preço e, se tiver, categoria, descrição e foto. */
function fromGenericList(list: any[]): PlatformImport {
  const notes: string[] = ['Arquivo lido como lista simples de produtos: complementos e tamanhos não são importados.'];
  const rows: SheetRow[] = [];
  let line = 1;
  for (const it of list) {
    if (!looksLikeItem(it)) continue;
    const name = tidy(pick(it, NAME_KEYS), 120);
    const raw = pick(it, PRICE_KEYS);
    const price = 'price_cents' in it && typeof it.price_cents === 'number' ? it.price_cents : cents(raw);
    if (!name || price == null) continue;
    const promoRaw = it.promo_price ?? it.preco_promocional ?? it.promotional_price;
    const promo = promoRaw == null || promoRaw === '' ? null : cents(promoRaw);
    rows.push({
      line: ++line,
      category: categoryOf(it) || 'Outros',
      name,
      description: text(it.description ?? it.descricao ?? it.descrição, 1000),
      priceCents: price,
      promoPriceCents: promo != null && promo < price ? promo : null,
      imageUrl: httpsUrl(it.image_url ?? it.image ?? it.imagem ?? it.foto),
      isAvailable: !(it.is_sold_out || it.esgotado || it.out) && it.is_active !== false && it.ativo !== false,
    });
  }
  return { platform: 'lista de produtos', rows: dedupe(rows, notes), groups: [], categoryGroups: [], neighborhoods: [], notes };
}

/**
 * Produtos e categorias em listas separadas (products[].category_id → categories[].id), como no
 * cardápio digital que exporta também company/config/settings. Promoção em on_sale + sale_price,
 * esgotado em sold_out. A foto pode vir só com o nome do arquivo: aí não dá para baixar.
 */
function fromProductsAndCategories(j: any): PlatformImport {
  const notes: string[] = [];
  const cats = new Map<string, { name: string; order: number }>();
  (j.categories as any[]).forEach((c, i) => {
    const name = tidy(c?.name ?? c?.nome, 80);
    if (c?.id != null && name) cats.set(String(c.id), { name, order: Number.isFinite(Number(c.position ?? c.order)) ? Number(c.position ?? c.order) : i });
  });
  const rows: (SheetRow & { order: number })[] = [];
  let line = 1;
  let photoNames = 0;
  let noCategory = 0;
  for (const p of j.products as any[]) {
    const name = tidy(pick(p, NAME_KEYS), 120);
    const price = cents(pick(p, PRICE_KEYS));
    if (!name || price == null) continue;
    const cat = cats.get(String(p.category_id));
    if (!cat) noCategory++;
    const sale = p.on_sale ? cents(p.sale_price) : null;
    const image = httpsUrl(p.image_url ?? p.image ?? p.imagem);
    if (!image && typeof p.image === 'string' && p.image.trim()) photoNames++;
    rows.push({
      line: ++line,
      order: cat?.order ?? 999,
      category: cat?.name ?? (categoryOf(p) || 'Outros'),
      name,
      description: text(p.description ?? p.descricao, 1000),
      priceCents: price,
      promoPriceCents: sale != null && sale < price ? sale : null,
      imageUrl: image,
      isAvailable: !p.sold_out && p.active !== false && p.is_active !== false,
      ...(p.highlight === true ? { badge: tidy(p.sale_label, 20) || 'Destaque' } : {}),
    });
  }
  rows.sort((a, b) => a.order - b.order || a.line - b.line);
  if (photoNames) notes.push(`As fotos de ${photoNames} produto(s) vieram só com o nome do arquivo, sem o endereço: cadastre as fotos no Cardápio depois de importar.`);
  if (noCategory) notes.push(`${noCategory} produto(s) sem categoria no arquivo entraram em "Outros".`);
  return {
    platform: 'cardápio digital (produtos e categorias)',
    rows: dedupe(
      rows.map(({ order: _o, ...r }) => r),
      notes,
    ),
    groups: [],
    categoryGroups: [],
    neighborhoods: [],
    notes,
  };
}

// ------------------------------------------------- iFood (pela integração)

const IFOOD_IMG = 'https://static-images.ifood.com.br/image/upload/t_high/pratos/';
const bySequence = (a: any, b: any) => (Number(a?.sequence ?? a?.index) || 0) - (Number(b?.sequence ?? b?.index) || 0);

/**
 * Cardápio lido do iFood pela integração (catálogo v2: categorias → itens → grupos → opções).
 * Preço "de/por" vira preço + promoção; item pausado entra esgotado; fotos com o endereço do iFood
 * (copiadas para o sistema depois de importar). Pizza (tamanhos e sabores) não entra.
 */
export function fromIfoodCatalog(categories: any[]): PlatformImport {
  const notes: string[] = [];
  const groups = new Map<string, ImportGroup & { order: number }>();
  const usedNames = new Set<string>();
  const rows: SheetRow[] = [];
  let line = 1;
  let pizzaCats = 0;
  let paused = 0;
  for (const c of [...categories].sort(bySequence)) {
    if (String(c?.template ?? 'DEFAULT').toUpperCase() !== 'DEFAULT') {
      pizzaCats++;
      continue;
    }
    const category = tidy(c?.name, 80) || 'Outros';
    const catOff = String(c?.status).toUpperCase() === 'UNAVAILABLE';
    for (const it of [...(c?.items ?? [])].sort(bySequence)) {
      const name = tidy(it?.name, 120);
      const value = cents(it?.price?.value);
      if (!name || value == null) continue;
      const original = cents(it?.price?.originalValue);
      const itemGroups: string[] = [];
      for (const g of [...(it?.optionGroups ?? [])].sort(bySequence)) {
        if (!g?.id) continue;
        let group = groups.get(g.id);
        if (!group) {
          const label = tidy(g.name, 80) || 'Complementos';
          let gname = label;
          if (usedNames.has(gname.toLowerCase())) gname = `${label} (${category})`.slice(0, 80);
          for (let i = 2; usedNames.has(gname.toLowerCase()); i++) gname = `${label} ${i}`;
          usedNames.add(gname.toLowerCase());
          const max = Math.max(1, Number(g.max) || 1);
          group = {
            name: gname,
            minSelect: Math.min(max, Math.max(0, Number(g.min) || 0)),
            maxSelect: max,
            order: groups.size,
            options: [...(g.options ?? [])]
              .sort(bySequence)
              .map((o: any) => ({ name: tidy(o?.name, 120), priceCents: cents(o?.price?.value) ?? 0, isAvailable: String(o?.status).toUpperCase() !== 'UNAVAILABLE' }))
              .filter((o) => o.name),
          };
          groups.set(g.id, group);
        }
        if (group.options.length) itemGroups.push(group.name);
      }
      const available = !catOff && String(it?.status).toUpperCase() !== 'UNAVAILABLE';
      if (!available) paused++;
      const img = typeof it?.imagePath === 'string' && it.imagePath.trim() ? it.imagePath.trim() : '';
      rows.push({
        line: ++line,
        category,
        name,
        description: text(it?.description, 1000),
        priceCents: original && original > value ? original : value,
        promoPriceCents: original && original > value ? value : null,
        sku: text(it?.externalCode, 60) || undefined,
        imageUrl: img ? (httpsUrl(img) ?? encodeURI(IFOOD_IMG + img.replace(/^\/+/, ''))) : undefined,
        isAvailable: available,
        ...(itemGroups.length ? { optionGroups: itemGroups } : {}),
      });
    }
  }
  if (pizzaCats) notes.push(`${pizzaCats} categoria(s) de pizza (tamanhos e sabores) não foram trazidas: cadastre as pizzas no Cardápio.`);
  if (paused) notes.push(`${paused} produto(s) estavam pausados no iFood e entram como esgotados.`);
  return {
    platform: 'iFood',
    rows: dedupe(rows, notes),
    groups: [...groups.values()].filter((g) => g.options.length).map(({ order: _o, ...g }) => g),
    categoryGroups: [],
    neighborhoods: [],
    notes,
  };
}

// ------------------------------------------------- Quero Delivery (pela integração)

/**
 * Cardápio lido da Quero pela integração: categorias + produtos com "variações" (grupos de
 * complementos: escolhaMin/escolhaMax e opções). Preço antigo maior que o atual vira promoção;
 * EM_FALTA entra esgotado; OCULTO entra esgotado com aviso; a foto padrão da Quero é ignorada.
 */
/** Cardápio da 99Food (GET /v3/item/item/list): preços em centavos, complementos ligados por id. */
export function fromNinetyNineMenu(data: { categories?: any[]; items?: any[]; modifier_groups?: any[] }): PlatformImport {
  const notes: string[] = [];
  const int = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : null);
  const items = new Map<string, any>();
  for (const it of data.items ?? []) if (it?.app_item_id != null) items.set(String(it.app_item_id), it);
  const groups = new Map<string, ImportGroup>();
  const usedNames = new Set<string>();
  let nested = 0;
  for (const g of data.modifier_groups ?? []) {
    const options = (g?.app_mg_items ?? [])
      .map((x: any) => {
        const it = items.get(String(x?.app_item_id));
        if (!it) return null;
        if (it.app_modifier_group_ids?.length) nested++;
        return { name: tidy(it.item_name, 120), priceCents: int(x?.price) ?? int(it.price) ?? 0, isAvailable: Number(it.status ?? 1) !== 2 };
      })
      .filter((o: any) => o?.name);
    if (!options.length) continue;
    const label = tidy(g.modifier_group_name, 80) || 'Complementos';
    let name = label;
    for (let i = 2; usedNames.has(name.toLowerCase()); i++) name = `${label} ${i}`;
    usedNames.add(name.toLowerCase());
    const max = Math.max(1, int(g.quantity_max_permitted) ?? 1);
    const min = Math.min(max, Number(g.is_required) === 1 ? Math.max(1, int(g.quantity_min_permitted) ?? 1) : (int(g.quantity_min_permitted) ?? 0));
    groups.set(String(g.app_modifier_group_id), { name, minSelect: min, maxSelect: max, options });
  }
  const rows: SheetRow[] = [];
  const seen = new Set<string>();
  let line = 1;
  let hidden = 0;
  let timed = 0;
  const push = (it: any, category: string) => {
    const name = tidy(it?.item_name, 120);
    const price = int(it?.price);
    if (!name || price == null || it.is_sold_separately === false) return;
    seen.add(String(it.app_item_id));
    const promo = int(it.activity_price);
    const available = Number(it.status ?? 1) !== 2;
    if (!available) hidden++;
    if (it.sold_info_intl?.length) timed++;
    const optionGroups = (it.app_modifier_group_ids ?? []).map((id: unknown) => groups.get(String(id))?.name).filter(Boolean) as string[];
    rows.push({
      line: ++line,
      category,
      name,
      description: text(it.short_desc, 1000),
      priceCents: price,
      promoPriceCents: promo != null && promo > 0 && promo < price ? promo : null,
      sku: text(it.app_external_id, 60) || undefined,
      imageUrl: httpsUrl(it.head_img),
      isAvailable: available,
      ...(optionGroups.length ? { optionGroups } : {}),
    });
  };
  const cats = [...(data.categories ?? [])].sort((a: any, b: any) => (Number(a?.priority) || 0) - (Number(b?.priority) || 0));
  for (const c of cats) {
    const category = tidy(c?.category_name, 80) || 'Outros';
    for (const id of c?.app_item_ids ?? []) {
      const it = items.get(String(id));
      if (it && !seen.has(String(id))) push(it, category);
    }
  }
  if (hidden) notes.push(`${hidden} produto(s) estavam indisponíveis na 99 e entram como esgotados.`);
  if (timed) notes.push(`${timed} produto(s) têm horário de venda na 99. Aqui eles entram à venda o dia todo: ajuste no Cardápio se precisar.`);
  if (nested) notes.push('Alguns complementos da 99 têm complementos dentro deles. Aqui entra só o primeiro nível: confira esses produtos no Cardápio.');
  return { platform: '99Food', rows: dedupe(rows, notes), groups: [...groups.values()], categoryGroups: [], neighborhoods: [], notes };
}

export function fromQueroCatalog(data: { categories: any[]; products: any[] }): PlatformImport {
  const notes: string[] = [];
  const cats = new Map<string, { name: string; order: number }>();
  (data.categories ?? []).forEach((c: any, i: number) => {
    const name = tidy(c?.nome, 80);
    if (c?._id && name) cats.set(String(c._id), { name, order: Number.isFinite(Number(c.ordemExibicao)) ? Number(c.ordemExibicao) : i });
  });
  const groups = new Map<string, ImportGroup>();
  const usedNames = new Set<string>();
  const rows: (SheetRow & { order: number })[] = [];
  let line = 1;
  let hidden = 0;
  let missing = 0;
  let biggest = 0;
  for (const p of data.products ?? []) {
    const name = tidy(p?.nome, 120);
    const price = cents(p?.preco);
    if (!name || price == null) continue;
    const cat = cats.get(String(p.produtoCategoriaId));
    const category = cat?.name ?? 'Outros';
    const old = cents(p?.precoAntigo);
    const status = String(p?.status ?? 'ATIVO').toUpperCase();
    if (status === 'OCULTO') hidden++;
    else if (status !== 'ATIVO') missing++;

    const itemGroups: string[] = [];
    for (const v of [...(p?.variacoes ?? [])].sort((a: any, b: any) => (Number(a?.ordemExibicao) || 0) - (Number(b?.ordemExibicao) || 0))) {
      if (v?.isAtivo === false) continue;
      const options = [...(v?.opcoes ?? [])]
        .sort((a: any, b: any) => (Number(a?.ordemExibicao) || 0) - (Number(b?.ordemExibicao) || 0))
        .map((o: any) => ({ name: tidy(o?.nome, 120), priceCents: cents(o?.preco) ?? 0, isAvailable: String(o?.status ?? 'ATIVO').toUpperCase() === 'ATIVO' }))
        .filter((o) => o.name);
      if (!options.length) continue;
      // o mesmo grupo pode estar em vários produtos: junta pelo id de referência (ou pelo conteúdo)
      const key = String(v.referenceId ?? `${tidy(v.nome, 80)}|${options.map((o) => `${o.name}:${o.priceCents}`).join(',')}`);
      let group = groups.get(key);
      if (!group) {
        const label = tidy(v.nome, 80) || 'Complementos';
        let gname = label;
        if (usedNames.has(gname.toLowerCase())) gname = `${label} (${name})`.slice(0, 80);
        for (let i = 2; usedNames.has(gname.toLowerCase()); i++) gname = `${label} ${i}`;
        usedNames.add(gname.toLowerCase());
        const max = Math.max(1, Number(v.escolhaMax) || 1);
        group = { name: gname, minSelect: Math.min(max, Math.max(0, Number(v.escolhaMin) || 0)), maxSelect: max, options };
        groups.set(key, group);
        if (String(v.tipoCalculo).toUpperCase() === 'MAIOR_VALOR') biggest++;
      }
      itemGroups.push(group.name);
    }

    const img = httpsUrl(p?.imagem?.src);
    rows.push({
      line: ++line,
      order: cat?.order ?? 999,
      category,
      name,
      description: text(p?.descricao, 1000),
      priceCents: old && old > price ? old : price,
      promoPriceCents: old && old > price ? price : null,
      sku: text(p?.codigoInterno, 60) || undefined,
      // a Quero põe uma imagem padrão (logo) em produto sem foto
      imageUrl: img && !p?.hasDefaultImagem && !/\/default\//.test(img) ? img : undefined,
      isAvailable: status === 'ATIVO',
      ...(itemGroups.length ? { optionGroups: itemGroups } : {}),
    });
  }
  rows.sort((a, b) => a.order - b.order || a.line - b.line);
  if (missing) notes.push(`${missing} produto(s) estavam em falta na Quero e entram como esgotados.`);
  if (hidden) notes.push(`${hidden} produto(s) estavam ocultos na Quero e entram como esgotados: ative no Cardápio os que quiser vender.`);
  if (biggest) notes.push(`${biggest} grupo(s) de complementos cobram pelo maior valor na Quero (ex.: pizza meio a meio). Aqui os preços das opções são somados: confira esses grupos no Cardápio.`);
  return {
    platform: 'Quero Delivery',
    rows: dedupe(
      rows.map(({ order: _o, ...r }) => r),
      notes,
    ),
    groups: [...groups.values()],
    categoryGroups: [],
    neighborhoods: [],
    notes,
  };
}

// ------------------------------------------------- Cardápio Web (categorias com itens)

/** "Delicie-se com o *PS Classic*" → sem os asteriscos de negrito do WhatsApp */
const plain = (v: unknown, max: number) => text(v, max).replace(/\*([^*\n]+)\*/g, '$1');
const byPosition = (a: any, b: any) => (Number(a?.position) || 0) - (Number(b?.position) || 0);

/**
 * Lista de categorias, cada uma com seus itens; complementos em add_ons → subitems
 * (Cardápio Web). SINGLE = escolhe 1, MULTIPLE = várias sem repetir, SUMMABLE = pode repetir a opção.
 */
function fromCategoryList(cats: any[]): PlatformImport {
  const notes: string[] = [];
  const rows: SheetRow[] = [];
  const groups = new Map<string, ImportGroup>();
  const usedNames = new Set<string>();
  let line = 1;
  let missing = 0;
  let hiddenCats = 0;
  let combos = 0;

  for (const c of [...cats].sort(byPosition)) {
    const category = tidy(c.name, 80) || 'Outros';
    const catActive = !c.status || c.status === 'ACTIVE';
    if (!catActive) hiddenCats++;
    for (const it of [...(c.items ?? [])].sort(byPosition)) {
      const name = tidy(it.name, 120);
      const price = cents(it.price);
      if (!name || price == null) continue;
      if (it.combo_steps?.length) combos++;
      const promo = it.promotional_price_active ? cents(it.promotional_price) : null;

      const itemGroups: string[] = [];
      for (const a of [...(it.add_ons ?? [])].sort(byPosition)) {
        if (a?.status && a.status !== 'ACTIVE') continue;
        const id = String(a.id ?? a.name);
        let g = groups.get(id);
        if (!g) {
          const label = tidy(a.name, 80) || 'Complementos';
          let gname = label;
          if (usedNames.has(gname.toLowerCase())) gname = `${label} (${category})`.slice(0, 80);
          for (let i = 2; usedNames.has(gname.toLowerCase()); i++) gname = `${label} ${i}`;
          usedNames.add(gname.toLowerCase());
          const max = Math.min(99, Math.max(1, a.choice_type === 'SINGLE' ? 1 : Number(a.maximum_quantity) || 1));
          g = { name: gname, minSelect: Math.min(max, Math.max(0, Number(a.minimum_quantity) || 0)), maxSelect: max, options: [] };
          groups.set(id, g);
          for (const o of [...(a.subitems ?? [])].sort(byPosition)) {
            const oname = tidy(o.name, 120);
            if (!oname || g.options.some((x) => x.name.toLowerCase() === oname.toLowerCase())) continue;
            // SUMMABLE: a mesma opção pode vir mais de uma vez (até o limite dela ou do grupo)
            const repeat = a.choice_type === 'SUMMABLE' ? Math.min(max, Math.max(1, Number(o.max_quantity) || max)) : 1;
            g.options.push({
              name: oname,
              description: plain(o.description, 300) || undefined,
              priceCents: cents(o.price) ?? 0,
              isAvailable: !o.status || o.status === 'ACTIVE',
              ...(repeat > 1 ? { maxQuantity: repeat } : {}),
            });
          }
        }
        if (g.options.length && !itemGroups.includes(g.name)) itemGroups.push(g.name);
      }

      const available = !it.status || it.status === 'ACTIVE';
      if (!available) missing++;
      rows.push({
        line: ++line,
        category,
        name,
        description: plain(it.description, 1000),
        priceCents: price,
        promoPriceCents: promo != null && promo < price ? promo : null,
        sku: text(it.custom_code, 60) || undefined,
        imageUrl: httpsUrl(it.image_url),
        isAvailable: available,
        ...(catActive ? {} : { showInCatalog: false }),
        ...(tidy(it.badge, 20) ? { badge: tidy(it.badge, 20) } : {}),
        ...(itemGroups.length ? { optionGroups: itemGroups.slice(0, 30) } : {}),
      });
    }
  }
  if (missing) notes.push(`${missing} produto(s) estavam em falta na outra plataforma e entram como esgotados.`);
  if (hiddenCats) notes.push(`${hiddenCats} categoria(s) estavam desativadas: os produtos delas entram fora do catálogo.`);
  if (combos) notes.push('Combos montados em etapas não têm as etapas importadas: confira os complementos deles no Cardápio.');
  return { platform: 'Cardápio Web', rows: dedupe(rows, notes), groups: [...groups.values()], categoryGroups: [], neighborhoods: [], notes };
}
