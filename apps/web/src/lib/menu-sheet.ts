import type { Menu } from './api';
import { parseSaleDays, saleDaysLabel } from './sale-days';

/**
 * Planilha do cardápio (CSV): exportar, baixar o modelo e ler a planilha para importar.
 * CSV com ";" e BOM: abre direto no Excel em português e no Google Planilhas.
 * Uma linha por produto. Pizza/açaí: preços por tamanho na coluna "precos_por_tamanho" ("Média=40,00 | Grande=50,00").
 */

export const SHEET_COLUMNS = [
  'categoria',
  'produto',
  'descricao',
  'preco',
  'preco_promocional',
  'precos_por_tamanho',
  'codigo',
  'serve_pessoas',
  'disponivel',
  'mostrar_no_catalogo',
  'complementos',
  'foto',
  'dias_de_venda',
] as const;

export interface SheetRow {
  line: number;
  category: string;
  name: string;
  description?: string;
  priceCents?: number;
  promoPriceCents?: number | null;
  sku?: string;
  serves?: number | null;
  isAvailable?: boolean;
  showInCatalog?: boolean;
  /** dias em que é vendido (0 = domingo); null = todos */
  saleDays?: number[] | null;
  imageUrl?: string;
  /** selo no card do catálogo (só vem de arquivo de outra plataforma) */
  badge?: string | null;
  sizePrices?: { size: string; priceCents: number; maxFlavors?: number }[];
  optionGroups?: string[];
}

// ------------------------------------------------------------------ CSV

/** Lê CSV com ";", "," ou tabulação (detecta pela primeira linha), aspas e quebras de linha dentro de aspas. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = count('\t') > count(';') && count('\t') > count(',') ? '\t' : count(';') >= count(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const csvCell = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const toCsv = (rows: string[][]) => '﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';

export function downloadCsv(fileName: string, rows: string[][]) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ------------------------------------------------------------- valores

const money = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/** "R$ 1.234,56", "12,5", "12.50", "12" → centavos. Vazio → undefined. */
export function parseMoney(v: string): number | undefined | null {
  let s = v.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '');
  if (!s) return undefined;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 1.234
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

function parseBool(v: string): boolean | undefined | null {
  const s = v.trim().toLowerCase();
  if (!s) return undefined;
  if (['sim', 's', 'yes', 'y', 'true', '1', 'x', 'ativo'].includes(s)) return true;
  if (['nao', 'não', 'n', 'no', 'false', '0', 'inativo', 'pausado'].includes(s)) return false;
  return null;
}

/** Cabeçalho sem acento, minúsculo e com "_" (aceita "Preço promocional", "PREÇO", "Nome"...). */
const norm = (h: string) =>
  h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

const ALIASES: Record<string, (typeof SHEET_COLUMNS)[number]> = {
  dias_de_venda: 'dias_de_venda',
  dias: 'dias_de_venda',
  categoria: 'categoria',
  category: 'categoria',
  grupo: 'categoria',
  secao: 'categoria',
  produto: 'produto',
  nome: 'produto',
  nome_do_produto: 'produto',
  item: 'produto',
  descricao: 'descricao',
  description: 'descricao',
  detalhes: 'descricao',
  preco: 'preco',
  valor: 'preco',
  preco_de_venda: 'preco',
  price: 'preco',
  preco_promocional: 'preco_promocional',
  promocao: 'preco_promocional',
  preco_promo: 'preco_promocional',
  precos_por_tamanho: 'precos_por_tamanho',
  tamanhos: 'precos_por_tamanho',
  codigo: 'codigo',
  cod: 'codigo',
  sku: 'codigo',
  codigo_pdv: 'codigo',
  serve_pessoas: 'serve_pessoas',
  serve: 'serve_pessoas',
  disponivel: 'disponivel',
  ativo: 'disponivel',
  mostrar_no_catalogo: 'mostrar_no_catalogo',
  no_catalogo: 'mostrar_no_catalogo',
  catalogo: 'mostrar_no_catalogo',
  complementos: 'complementos',
  adicionais: 'complementos',
  foto: 'foto',
  imagem: 'foto',
  imagem_url: 'foto',
  url_da_imagem: 'foto',
};

export interface ParsedSheet {
  rows: SheetRow[];
  problems: { line: number; message: string }[];
  /** colunas da planilha que não reconhecemos (ignoradas) */
  ignored: string[];
}

/** Planilha → linhas para a API. Linhas vazias são puladas; problemas de leitura voltam com o número da linha. */
export function readSheet(text: string): ParsedSheet {
  const table = parseCsv(text);
  const header = (table[0] ?? []).map((h) => ALIASES[norm(h)]);
  const ignored = (table[0] ?? []).filter((h, i) => h.trim() && !header[i]);
  const problems: ParsedSheet['problems'] = [];
  if (!header.includes('categoria') || !header.includes('produto')) {
    return { rows: [], ignored, problems: [{ line: 1, message: 'A primeira linha precisa ter as colunas "categoria" e "produto". Baixe o modelo para ver o formato.' }] };
  }
  const rows: SheetRow[] = [];
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const get = (col: (typeof SHEET_COLUMNS)[number]) => {
      const idx = header.indexOf(col);
      return idx >= 0 ? (cells[idx] ?? '').trim() : undefined;
    };
    if (cells.every((c) => !c.trim())) return;
    const category = get('categoria') ?? '';
    const name = get('produto') ?? '';
    if (!category || !name) {
      problems.push({ line, message: 'Falta a categoria ou o nome do produto' });
      return;
    }
    const row: SheetRow = { line, category: category.slice(0, 80), name: name.slice(0, 120) };
    const desc = get('descricao');
    if (desc !== undefined) row.description = desc.slice(0, 1000);

    const price = get('preco');
    if (price) {
      const v = parseMoney(price);
      if (v === null) problems.push({ line, message: `Preço inválido: "${price}"` });
      else if (v !== undefined) row.priceCents = v;
    }
    const promo = get('preco_promocional');
    if (promo !== undefined) {
      const v = parseMoney(promo);
      if (v === null) problems.push({ line, message: `Preço promocional inválido: "${promo}"` });
      else row.promoPriceCents = v ?? null;
    }
    const sizes = get('precos_por_tamanho');
    if (sizes) {
      const list: { size: string; priceCents: number }[] = [];
      for (const part of sizes.split('|').map((p) => p.trim()).filter(Boolean)) {
        const m = part.match(/^(.+?)\s*[=:]\s*(.+)$/);
        const v = m ? parseMoney(m[2]) : null;
        if (!m || v == null) problems.push({ line, message: `Preço por tamanho inválido: "${part}" (use Tamanho=preço, separados por |)` });
        else list.push({ size: m[1].trim().slice(0, 40), priceCents: v });
      }
      if (list.length) row.sizePrices = list;
    }
    const sku = get('codigo');
    if (sku !== undefined) row.sku = sku.slice(0, 60);
    const serves = get('serve_pessoas');
    if (serves) {
      const n = Number(serves);
      if (Number.isInteger(n) && n >= 1 && n <= 100) row.serves = n;
      else problems.push({ line, message: `"Serve" precisa ser um número de 1 a 100` });
    }
    for (const [col, field] of [
      ['disponivel', 'isAvailable'],
      ['mostrar_no_catalogo', 'showInCatalog'],
    ] as const) {
      const v = get(col);
      if (v) {
        const b = parseBool(v);
        if (b === null) problems.push({ line, message: `Use sim ou não em "${col}"` });
        else if (b !== undefined) row[field] = b;
      }
    }
    const groups = get('complementos');
    if (groups !== undefined) row.optionGroups = groups.split('|').map((g) => g.trim().slice(0, 80)).filter(Boolean);
    const days = get('dias_de_venda');
    if (days !== undefined) {
      const list = parseSaleDays(days);
      if (list === undefined) problems.push({ line, message: `Em "dias_de_venda", use os dias separados por vírgula (ex.: qui, sex, sáb)` });
      else row.saleDays = list;
    }
    const photo = get('foto');
    if (photo) row.imageUrl = photo.slice(0, 2000);
    rows.push(row);
  });
  return { rows, problems, ignored };
}

// ------------------------------------------------------------ exportar

/** Cardápio da loja → linhas da planilha (fotos enviadas pelo painel não vão: só links https). */
export function menuToSheet(menu: Menu): string[][] {
  const groupName = new Map(menu.optionGroups.map((g) => [g.id, g.name]));
  const out: string[][] = [[...SHEET_COLUMNS]];
  for (const c of menu.categories) {
    for (const p of c.products) {
      const pizza = c.kind === 'pizza';
      const sizePrices = pizza
        ? (c.sizes ?? [])
            .filter((s) => p.sizePrices?.[s.id] != null)
            .map((s) => `${s.name}=${money(p.sizePrices![s.id])}`)
            .join(' | ')
        : '';
      out.push([
        c.name,
        p.name,
        p.description ?? '',
        pizza ? '' : money(p.priceCents),
        !pizza && p.promoPriceCents != null ? money(p.promoPriceCents) : '',
        sizePrices,
        p.sku ?? '',
        p.serves ? String(p.serves) : '',
        p.isAvailable ? 'sim' : 'não',
        p.showInCatalog ? 'sim' : 'não',
        pizza ? '' : (p.optionGroupIds ?? []).map((id) => groupName.get(id) ?? '').filter(Boolean).join(' | '),
        p.imageUrl && /^https?:\/\//.test(p.imageUrl) ? p.imageUrl : '',
        saleDaysLabel(p.saleDays).replace('Só ', '').replace(' e ', ', '),
      ]);
    }
  }
  return out;
}

/** Modelo com exemplos de produto comum e de pizza. */
export const SHEET_TEMPLATE: string[][] = [
  [...SHEET_COLUMNS],
  ['Lanches', 'X-Burguer', 'Pão, carne 150 g, queijo e salada', '22,90', '', '', 'XB01', '1', 'sim', 'sim', 'Adicionais', '', ''],
  ['Lanches', 'X-Bacon', 'Pão, carne 150 g, queijo e bacon', '26,90', '24,90', '', 'XB02', '1', 'sim', 'sim', 'Adicionais', '', ''],
  ['Pratos', 'Feijoada', 'Servida na quinta, sexta e sábado', '32,00', '', '', '', '1', 'sim', 'sim', '', '', 'qui, sex, sáb'],
  ['Bebidas', 'Refrigerante lata', '350 ml', '6,00', '', '', '', '', 'sim', 'sim', '', '', ''],
  ['Pizzas', 'Calabresa', 'Molho, mussarela, calabresa e cebola', '', '', 'Média=39,90 | Grande=49,90', '', '', 'sim', 'sim', '', '', ''],
  ['Pizzas', 'Frango com catupiry', 'Molho, frango desfiado e catupiry', '', '', 'Média=42,90 | Grande=54,90', '', '', 'sim', 'sim', '', '', ''],
];
