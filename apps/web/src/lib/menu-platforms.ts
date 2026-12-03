import type { SheetRow } from './menu-sheet';

/**
 * Cardápio exportado de outras plataformas (o JSON do cardápio digital) → o formato da importação.
 * Suportados: Sisfood e Anota AI. O resultado passa pela mesma conferência da planilha antes de gravar.
 */

export interface ImportGroup {
  name: string;
  minSelect: number;
  maxSelect: number;
  options: { name: string; description?: string; priceCents: number; isAvailable?: boolean; sizePrices?: { size: string; priceCents: number }[] }[];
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
  if (json?.data?.menu?.menu && json?.data?.establishment) return fromAnotaAi(json.data);
  throw new Error('Não reconhecemos este arquivo. Por enquanto importamos o cardápio do Sisfood e do Anota AI (ou a planilha CSV no nosso modelo).');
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
                row = { line: ++line, category, name, description: text(f.description, 1000), imageUrl: httpsUrl(f.image), sizePrices: [], isAvailable: !f.out };
                flavors.set(name.toLowerCase(), row);
              }
              row.sizePrices!.push({ size, priceCents: price });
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
        ...(itemGroups.length ? { optionGroups: itemGroups } : {}),
      });
    }
  }

  const regions: any[] = d.establishment?.units?.[0]?.regions ?? [];
  const neighborhoods = regions.filter((r) => r.active !== false).map((r) => ({ name: tidy(r.name, 120), feeCents: cents(r.price) ?? 0 })).filter((n) => n.name);
  if (regions.some((r) => /\//.test(r.name ?? ''))) notes.push('Algumas regiões de entrega juntam vários bairros num nome só: confira em Lojas > Bairros depois de importar.');
  return { platform: 'Anota AI', rows, groups: [...groups.values()], categoryGroups, neighborhoods, notes };
}
