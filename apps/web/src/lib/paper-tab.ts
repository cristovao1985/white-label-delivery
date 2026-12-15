/**
 * Comanda de papel lida pela câmera (leitura de marcações, sem IA).
 *
 * A comanda é desenhada em milímetros (SVG) e impressa pelo navegador. O leitor:
 *   1. acha os 4 quadrados pretos dos cantos;
 *   2. "endireita" a foto (homografia) para as coordenadas da comanda, em mm;
 *   3. lê o código de quadradinhos (número da comanda + versão do modelo + conferência);
 *   4. mede quanto cada bolinha está pintada.
 * A escala da impressão não importa: tudo é medido em relação aos cantos.
 */
import { api, formatBRL } from './api';

// ------------------------------------------------------------------ modelo

export interface PaperTabConfig {
  version: number;
  openPriceProductId: string | null;
  itemIds: string[];
  /** A4 (2 por folha) ou bobina de 80 mm da impressora térmica; sem o campo, A4 */
  paper?: PaperSize;
}

export type PaperSize = 'a4' | 'roll80';
export const PAPER_SIZE_LABEL: Record<PaperSize, string> = { a4: 'Folha A4 (impressora comum)', roll80: 'Impressora térmica 80 mm' };

export interface PaperTabProduct {
  id: string;
  name: string;
  priceCents: number;
  promoPriceCents: number | null;
  openPrice: boolean;
  soldByWeight: boolean;
  isAvailable: boolean;
  categoryName: string;
}

export interface PaperTabSetup {
  /** nome da marca (impresso em destaque) */
  brandName: string;
  storeName: string;
  config: PaperTabConfig | null;
  products: PaperTabProduct[];
}

export const PAPER_TAB_MAX_ITEMS = 14;
export const PAPER_TAB_MAX_NUMBER = 999;

export const getPaperTab = (storeId: string) => api<PaperTabSetup>(`/stores/${storeId}/paper-tab`);
export const savePaperTab = (storeId: string, body: { openPriceProductId: string | null; itemIds: string[]; paper: PaperSize }) =>
  api<PaperTabConfig>(`/stores/${storeId}/paper-tab`, { method: 'PUT', json: body, notify: 'Modelo da comanda salvo' });
export const paperTabToday = (storeId: string, number: number) =>
  api<{ id: string; number: number; totalCents: number; status: string; placedAt: string }[]>(`/stores/${storeId}/paper-tab/${number}/today`);

// --------------------------------------------------------------- geometria (mm)

/** linha do valor: centena, dezena, unidade, 1ª e 2ª casa dos centavos */
const VALUE_ROWS = ['Centena', 'Dezena', 'Unidade', 'Centavo ×10', 'Centavo'];
const VALUE_ROWS_SHORT = ['Centena', 'Dezena', 'Unidade', 'Cent. ×10', 'Centavo'];
const VALUE_MULT = [10000, 1000, 100, 10, 1];
const ITEM_QTY = [1, 2, 3, 4, 5];
/**
 * código: 16 quadradinhos (10 bits do número, 4 da versão, 2 de conferência), com um quadrado preto fixo em
 * cada ponta (marca onde o código começa e termina: sem isso, ler deslocado de uma casa pode dar outro número)
 */
const CODE_BITS = 16;

/** Onde fica cada coisa na comanda, em mm. O desenho e a leitura usam a mesma conta. */
interface Geometry {
  paper: PaperSize;
  W: number;
  H: number;
  /** quadrados pretos dos cantos: lado e centros (cima-esq, cima-dir, baixo-dir, baixo-esq) */
  fid: number;
  fidCenters: [number, number][];
  code: { y: number; x0: number; step: number; size: number };
  /** faixa sem impressão, para medir o branco do papel */
  white: { y: number; xs: number[] };
  bubbleR: number;
  hasValue: boolean;
  value: { x0: number; step: number; titleY: number; headerY: number; rowsY: number[]; exampleY: number };
  items: { x0: number; step: number; titleY: number; headerY: number; rowsY: number[]; rowStep: number };
  /** linhas finais de instrução */
  footerY: number;
}

const corners = (W: number, H: number, inset: number): [number, number][] => [
  [inset, inset],
  [W - inset, inset],
  [W - inset, H - inset],
  [inset, H - inset],
];

function geometryOf(config: Pick<PaperTabConfig, 'paper' | 'openPriceProductId'>, itemCount: number): Geometry {
  const hasValue = !!config.openPriceProductId;
  if (config.paper === 'roll80') {
    // bobina: 72 mm de área de impressão; a altura cresce com o número de itens
    const W = 72;
    const valueRowsY = hasValue ? VALUE_ROWS.map((_, i) => 40 + i * 5.4) : [];
    const exampleY = hasValue ? valueRowsY[4] + 5 : 0;
    const itemsTitleY = hasValue ? valueRowsY[4] + 11 : 31;
    const itemsHeaderY = itemsTitleY + 4.5;
    const rowStep = 5.6;
    const itemRowsY = Array.from({ length: itemCount }, (_, i) => itemsHeaderY + 5 + i * rowStep);
    const last = itemCount ? itemRowsY[itemCount - 1] : hasValue ? exampleY : 30;
    const H = Math.ceil((last + 20.5) * 2) / 2;
    return {
      paper: 'roll80',
      W,
      H,
      fid: 8,
      fidCenters: corners(W, H, 5),
      code: { y: 24, x0: W / 2 - 7.5 * 3.6, step: 3.6, size: 2.6 },
      white: { y: 20.5, xs: [14, 25, 36, 47, 58] },
      bubbleR: 2.1,
      hasValue,
      value: { x0: 19, step: 5.5, titleY: 31, headerY: 35.5, rowsY: valueRowsY, exampleY },
      items: { x0: 47.5, step: 5.5, titleY: itemsTitleY, headerY: itemsHeaderY, rowsY: itemRowsY, rowStep },
      footerY: last + 6.5,
    };
  }
  const W = 138;
  const H = 196;
  const itemsTitleY = hasValue ? 92 : 44;
  const itemsHeaderY = itemsTitleY + 6;
  // com o valor, as linhas ficam mais juntas para caberem 14 itens acima dos cantos de baixo
  const rowStep = hasValue ? 5.8 : 6.5;
  const valueRowsY = hasValue ? VALUE_ROWS.map((_, i) => 54 + i * 6.6) : [];
  return {
    paper: 'a4',
    W,
    H,
    fid: 10,
    fidCenters: corners(W, H, 8),
    code: { y: 31, x0: 20, step: 6.6, size: 4 },
    white: { y: 24, xs: [20, 45, 70, 95, 120] },
    bubbleR: 2.5,
    hasValue,
    value: { x0: 50, step: 8.6, titleY: 42, headerY: 48, rowsY: valueRowsY, exampleY: hasValue ? valueRowsY[4] + 6.5 : 0 },
    items: { x0: 84, step: 8, titleY: itemsTitleY, headerY: itemsHeaderY, rowsY: Array.from({ length: itemCount }, (_, i) => itemsHeaderY + 6 + i * rowStep), rowStep },
    footerY: H - 9,
  };
}

/** Tamanho da comanda impressa (mm), para a tela mostrar a prévia. */
export const paperTabSize = (config: PaperTabConfig) => {
  const g = geometryOf(config, config.itemIds.length);
  return { width: g.W, height: g.H };
};

// ------------------------------------------------------------------ código

function encode(number: number, version: number) {
  const bits: number[] = [];
  for (let i = 0; i < 10; i++) bits.push((number >> i) & 1);
  for (let i = 0; i < 4; i++) bits.push((version >> i) & 1);
  const ones = bits.reduce((n, b) => n + b, 0);
  bits.push(ones & 1, (ones >> 1) & 1);
  return bits;
}

function decode(bits: number[]) {
  const ones = bits.slice(0, 14).reduce((n, b) => n + b, 0);
  if (bits[14] !== (ones & 1) || bits[15] !== ((ones >> 1) & 1)) return null;
  let number = 0;
  for (let i = 0; i < 10; i++) number |= bits[i] << i;
  let version = 0;
  for (let i = 0; i < 4; i++) version |= bits[10 + i] << i;
  if (number < 1 || number > PAPER_TAB_MAX_NUMBER) return null;
  return { number, version };
}

// --------------------------------------------------------------- impressão

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Uma comanda em SVG (unidades em mm). */
export function paperTabSvg(opts: { brandName: string; storeName: string; number: number; config: PaperTabConfig; products: PaperTabProduct[] }) {
  const { brandName, storeName, number, config, products } = opts;
  const byId = new Map(products.map((p) => [p.id, p]));
  const open = config.openPriceProductId ? byId.get(config.openPriceProductId) : undefined;
  const items = config.itemIds.map((id) => byId.get(id)).filter((p): p is PaperTabProduct => !!p);
  const G = geometryOf({ paper: config.paper, openPriceProductId: open ? open.id : null }, items.length);
  const roll = G.paper === 'roll80';
  const out: string[] = [];
  const text = (x: number, y: number, s: string, size: number, extra = '') =>
    out.push(`<text x="${x}" y="${y}" font-size="${size}" font-family="Arial, Helvetica, sans-serif" ${extra}>${esc(s)}</text>`);
  // térmica não imprime cinza claro direito: traços pretos e finos
  const bubbleStroke = roll ? 'stroke="#000" stroke-width="0.2"' : 'stroke="#888" stroke-width="0.3"';
  const bubble = (x: number, y: number) => out.push(`<circle cx="${x}" cy="${y}" r="${G.bubbleR}" fill="none" ${bubbleStroke}/>`);
  const subtitle = brandName === storeName ? 'COMANDA' : `COMANDA · ${storeName.toUpperCase()}`;

  out.push(`<rect x="0" y="0" width="${G.W}" height="${G.H}" fill="#fff"/>`);
  if (!roll) out.push(`<rect x="0.2" y="0.2" width="${G.W - 0.4}" height="${G.H - 0.4}" fill="none" stroke="#bbb" stroke-width="0.3" stroke-dasharray="2 2"/>`);
  for (const [x, y] of G.fidCenters) out.push(`<rect x="${x - G.fid / 2}" y="${y - G.fid / 2}" width="${G.fid}" height="${G.fid}" fill="#000"/>`);

  // cabeçalho
  if (roll) {
    text(G.W / 2, 6.2, clip(brandName, 28), 3.3, 'font-weight="700" text-anchor="middle"');
    text(G.W / 2, 10.5, clip(subtitle, 32), 2.3, 'text-anchor="middle" letter-spacing="0.3"');
    text(G.W / 2, 17, `Nº ${String(number).padStart(3, '0')}`, 6, 'font-weight="700" text-anchor="middle"');
  } else {
    text(17, 11, clip(brandName, 30), 5, 'font-weight="700"');
    text(17, 17, clip(subtitle, 40), 3.2, 'fill="#555" letter-spacing="0.6"');
    text(G.W - 17, 19, `Nº ${String(number).padStart(3, '0')}`, 9, 'font-weight="700" text-anchor="end"');
  }
  const { code } = G;
  [1, ...encode(number, config.version), 1].forEach((b, j) => {
    const i = j - 1;
    const x = code.x0 + i * code.step - code.size / 2;
    const y = code.y - code.size / 2;
    out.push(
      b
        ? `<rect x="${x}" y="${y}" width="${code.size}" height="${code.size}" fill="#000"/>`
        : `<rect x="${x}" y="${y}" width="${code.size}" height="${code.size}" fill="none" stroke="#ccc" stroke-width="0.25"/>`,
    );
  });
  const ruleY = code.y + code.size / 2 + (roll ? 2.2 : 3.5);
  out.push(`<line x1="${roll ? 1 : 6}" y1="${ruleY}" x2="${G.W - (roll ? 1 : 6)}" y2="${ruleY}" stroke="#000" stroke-width="0.3"/>`);

  // valor do self-service
  const V = G.value;
  if (open) {
    if (roll) text(1, V.titleY, `${clip(open.name.toUpperCase(), 18)} — VALOR R$`, 2.8, 'font-weight="700"');
    else {
      text(8, V.titleY, `${clip(open.name.toUpperCase(), 26)} — VALOR (R$)`, 3.6, 'font-weight="700"');
      text(G.W - 8, V.titleY, 'um número por linha', 2.6, 'fill="#666" text-anchor="end"');
    }
    for (let d = 0; d < 10; d++) text(V.x0 + d * V.step, V.headerY, String(d), roll ? 2.6 : 3, 'font-weight="700" text-anchor="middle"');
    V.rowsY.forEach((y, r) => {
      text(roll ? 1 : 8, y + 1, (roll ? VALUE_ROWS_SHORT : VALUE_ROWS)[r], roll ? 2.3 : 3);
      for (let d = 0; d < 10; d++) bubble(V.x0 + d * V.step, y);
    });
    if (roll) text(1, V.exampleY, 'Ex.: R$ 32,50 → 0 · 3 · 2 · 5 · 0 (um número por linha)', 2.1);
    else text(8, V.exampleY, 'Ex.: R$ 32,50 → Centena 0 · Dezena 3 · Unidade 2 · Centavo ×10 5 · Centavo 0', 2.5, 'fill="#666"');
  }

  // itens com quantidade
  const I = G.items;
  if (items.length) {
    if (roll) text(1, I.titleY, 'ITENS — pinte a quantidade (2 + 3 = 5)', 2.8, 'font-weight="700"');
    else text(8, I.titleY, 'ITENS — pinte a quantidade (pode somar: 2 + 3 = 5)', 3.6, 'font-weight="700"');
    ITEM_QTY.forEach((q, k) => text(I.x0 + k * I.step, I.headerY, String(q), roll ? 2.6 : 3, 'font-weight="700" text-anchor="middle"'));
    items.forEach((p, i) => {
      const y = I.rowsY[i];
      const price = formatBRL(p.promoPriceCents ?? p.priceCents);
      if (roll) {
        // sem fundo cinza (a térmica imprime em pontinhos): uma linha fina entre os itens
        if (i > 0) out.push(`<line x1="1" y1="${y - I.rowStep / 2}" x2="${G.W - 1}" y2="${y - I.rowStep / 2}" stroke="#000" stroke-width="0.1"/>`);
        text(1, y + 1, clip(p.name, 16), 2.8);
        text(I.x0 - 3.5, y + 0.9, price, 2.1, 'text-anchor="end"');
      } else {
        if (i % 2 === 0) out.push(`<rect x="6" y="${y - I.rowStep / 2}" width="${G.W - 12}" height="${I.rowStep}" fill="#f2f2f2"/>`);
        text(8, y + 1.2, clip(p.name, 26), 3.4);
        text(I.x0 - 5, y + 1.2, price, 2.8, 'fill="#555" text-anchor="end"');
      }
      ITEM_QTY.forEach((_, k) => bubble(I.x0 + k * I.step, y));
    });
  }

  if (roll) {
    text(G.W / 2, G.footerY, 'Pinte as bolinhas por inteiro, com caneta escura.', 2.3, 'text-anchor="middle"');
    text(G.W / 2, G.footerY + 3, 'Não escreva sobre os quadrados pretos.', 2.1, 'text-anchor="middle"');
  } else {
    text(G.W / 2, G.footerY, 'Pinte as bolinhas por inteiro, com caneta escura.', 2.8, 'fill="#444" text-anchor="middle"');
    text(G.W / 2, G.footerY + 3.5, 'Não escreva sobre os quadrados pretos.', 2.6, 'fill="#666" text-anchor="middle"');
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${G.W}mm" height="${G.H}mm" viewBox="0 0 ${G.W} ${G.H}">${out.join('')}</svg>`;
}

/**
 * Comandas prontas para imprimir, sempre em retrato (a impressora não precisa girar nada):
 * A4 com 4 comandas (2 × 2, um pouco menores) ou 2 comandas deitadas, uma em cima da outra; ou uma por
 * corte na bobina de 80 mm. A leitura não depende do tamanho impresso (mede tudo pelos cantos).
 */
export function paperTabPrintHtml(opts: {
  brandName: string;
  storeName: string;
  from: number;
  to: number;
  config: PaperTabConfig;
  products: PaperTabProduct[];
  /** só no A4: comandas por folha (padrão 4) */
  perSheet?: 2 | 4;
}) {
  const svgs: string[] = [];
  for (let n = opts.from; n <= opts.to; n++) svgs.push(paperTabSvg({ ...opts, number: n }));
  const head = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Comandas ${opts.from}–${opts.to}</title>`;
  const autoPrint = '<script>window.onload = function () { setTimeout(function () { window.print(); }, 300); };</script>';
  const { width: W, height: H } = paperTabSize(opts.config);
  if (opts.config.paper === 'roll80') {
    // como a impressão dos pedidos: retrato, a largura vem da bobina; uma comanda por página (a impressora corta entre elas)
    return `${head}
<style>
@page { size: portrait; margin: 0; }
html, body { margin: 0; padding: 0; }
/* 64 mm: folga de sobra nas laterais (muitas térmicas não imprimem rente à borda) */
.card { width: 64mm; margin: 0 auto; padding: 3mm 0; page-break-after: always; break-after: page; }
.card svg { width: 64mm; height: auto; }
.card:last-child { page-break-after: auto; break-after: auto; }
.card svg { display: block; }
</style></head><body>${svgs.map((svg) => `<div class="card">${svg}</div>`).join('')}
${autoPrint}
</body></html>`;
  }
  if ((opts.perSheet ?? 4) === 4) {
    // 4 por folha: cada comanda em pé num quarto da folha (A6), reduzida para 74%
    const k = 0.74;
    const small = (svg: string) => svg.replace(`width="${W}mm" height="${H}mm"`, `width="${(W * k).toFixed(1)}mm" height="${(H * k).toFixed(1)}mm"`);
    const pages: string[] = [];
    for (let i = 0; i < svgs.length; i += 4) pages.push(`<section class="page">${svgs.slice(i, i + 4).map((s) => `<div class="card">${small(s)}</div>`).join('')}</section>`);
    return `${head}
<style>
@page { size: A4 portrait; margin: 0; }
html, body { margin: 0; padding: 0; background: #e5e5e5; }
.page { width: 210mm; height: 296mm; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; place-items: center; background: #fff; margin: 0 auto 8mm; page-break-after: always; break-after: page; overflow: hidden; }
.page:last-child { page-break-after: auto; break-after: auto; }
.card svg { display: block; }
@media print { html, body { background: #fff; } .page { margin: 0; } }
</style></head><body>${pages.join('')}
${autoPrint}
</body></html>`;
  }
  // 2 por folha, em pé: cada comanda vai deitada (girada 90°); o leitor aceita a foto em qualquer posição
  const lying = (svg: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${H}mm" height="${W}mm" viewBox="0 0 ${H} ${W}"><g transform="translate(0 ${W}) rotate(-90)">${svg.replace(`width="${W}mm" height="${H}mm"`, `width="${W}" height="${H}"`)}</g></svg>`;
  const pages: string[] = [];
  for (let i = 0; i < svgs.length; i += 2) pages.push(`<section class="page">${svgs.slice(i, i + 2).map((s) => `<div class="card">${lying(s)}</div>`).join('')}</section>`);
  return `${head}
<style>
@page { size: A4 portrait; margin: 0; }
html, body { margin: 0; padding: 0; background: #e5e5e5; }
.page { width: 210mm; height: 296mm; display: flex; flex-direction: column; align-items: center; justify-content: space-evenly; background: #fff; margin: 0 auto 8mm; page-break-after: always; break-after: page; overflow: hidden; }
.page:last-child { page-break-after: auto; break-after: auto; }
.card svg { display: block; }
@media print { html, body { background: #fff; } .page { margin: 0; } }
</style></head><body>${pages.join('')}
${autoPrint}
</body></html>`;
}

// ------------------------------------------------------------------ leitura

export interface ReadResult {
  number: number;
  version: number;
  /** null: a comanda não tem a linha do valor ou nada foi pintado */
  valueCents: number | null;
  /** quantidade lida por item, na ordem do modelo */
  quantities: number[];
  /** linhas com mais de uma bolinha pintada no valor, ou valor incompleto */
  warnings: string[];
  /** comanda endireitada, com as marcações lidas destacadas */
  previewUrl: string;
  /** foto reduzida (JPEG), guardada junto do pedido */
  photoUrl: string;
}

export class ReadError extends Error {}

type Mat = number[];
/** Homografia que leva os pontos src (mm) para dst (px). */
function homography(src: [number, number][], dst: [number, number][]): Mat {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  // eliminação de Gauss com pivô
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new ReadError('Não consegui alinhar a comanda. Tire a foto de frente, com a comanda inteira.');
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return [...b.map((v, i) => v / A[i][i]), 1];
}

const project = (H: Mat, x: number, y: number): [number, number] => {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
};

interface Gray {
  w: number;
  h: number;
  px: Uint8ClampedArray;
}

function sample(g: Gray, x: number, y: number) {
  const xi = Math.min(g.w - 2, Math.max(0, Math.floor(x)));
  const yi = Math.min(g.h - 2, Math.max(0, Math.floor(y)));
  const fx = Math.min(1, Math.max(0, x - xi));
  const fy = Math.min(1, Math.max(0, y - yi));
  const i = yi * g.w + xi;
  const a = g.px[i] * (1 - fx) + g.px[i + 1] * fx;
  const c = g.px[i + g.w] * (1 - fx) + g.px[i + g.w + 1] * fx;
  return a * (1 - fy) + c * fy;
}

/** Média do cinza num disco de raio r (mm) em volta de (x, y) mm. */
function discMean(g: Gray, H: Mat, x: number, y: number, r: number) {
  let sum = 0;
  let n = 0;
  for (let dy = -r; dy <= r + 1e-9; dy += r / 3) {
    for (let dx = -r; dx <= r + 1e-9; dx += r / 3) {
      if (dx * dx + dy * dy > r * r) continue;
      const [u, v] = project(H, x + dx, y + dy);
      sum += sample(g, u, v);
      n++;
    }
  }
  return sum / n;
}

/** Componentes escuros quase quadrados e cheios: candidatos a cantos da comanda. */
function findSquares(g: Gray) {
  const { w, h, px } = g;
  // limiar local: mais escuro que 70% da média da vizinhança (aguenta sombra e luz desigual)
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += px[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row;
    }
  }
  const R = Math.max(8, Math.round(Math.max(w, h) / 16));
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - R);
    const y1 = Math.min(h, y + R + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R);
      const x1 = Math.min(w, x + R + 1);
      const s = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = s / ((x1 - x0) * (y1 - y0));
      dark[y * w + x] = px[y * w + x] < mean * 0.7 && px[y * w + x] < 150 ? 1 : 0;
    }
  }
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const found: { area: number; cx: number; cy: number }[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!dark[start] || seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let area = 0;
    let sx = 0;
    let sy = 0;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    while (top) {
      const i = stack[--top];
      const x = i % w;
      const y = (i - x) / w;
      area++;
      sx += x;
      sy += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb) {
        if (j >= 0 && dark[j] && !seen[j]) {
          seen[j] = 1;
          stack[top++] = j;
        }
      }
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (bw < 6 || bh < 6) continue;
    const ratio = bw / bh;
    if (ratio < 0.6 || ratio > 1.65) continue;
    // quadrado (mesmo inclinado ou em perspectiva) preenche boa parte da caixa; letras e traços não
    if (area / (bw * bh) < 0.55) continue;
    if (area > w * h * 0.05) continue;
    found.push({ area, cx: sx / area, cy: sy / area });
  }
  return found;
}

async function loadGray(file: Blob, maxSide: number) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const px = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) px[i] = (rgba[i * 4] * 299 + rgba[i * 4 + 1] * 587 + rgba[i * 4 + 2] * 114) / 1000;
  return { gray: { w, h, px } as Gray, canvas };
}

/**
 * Lê a foto da comanda. `layoutFor` devolve o modelo da versão impressa (ou null se a versão não é a
 * atual da loja: a comanda foi impressa com um modelo antigo).
 */
export async function readPaperTab(file: Blob, config: PaperTabConfig): Promise<ReadResult> {
  const { gray: g, canvas } = await loadGray(file, 1400);
  const squares = findSquares(g);
  if (squares.length < 4) throw new ReadError('Não achei os 4 quadrados pretos dos cantos. Tire a foto com a comanda inteira aparecendo, de frente e com boa luz.');
  // os 4 cantos são os maiores quadrados; cada um no seu extremo da imagem
  const maxArea = Math.max(...squares.map((s) => s.area));
  const big = squares.filter((s) => s.area >= maxArea * 0.4);
  if (big.length < 4) throw new ReadError('Não achei os 4 quadrados pretos dos cantos. Tire a foto com a comanda inteira aparecendo.');
  const pick = (f: (s: { cx: number; cy: number }) => number) => big.reduce((a, b) => (f(b) > f(a) ? b : a));
  const tl = pick((s) => -(s.cx + s.cy));
  const br = pick((s) => s.cx + s.cy);
  const tr = pick((s) => s.cx - s.cy);
  const bl = pick((s) => s.cy - s.cx);
  const corners = [tl, tr, br, bl];
  if (new Set(corners).size < 4) throw new ReadError('Não consegui identificar os cantos da comanda. Tente de novo, de frente para a comanda.');

  const G = geometryOf(config, config.itemIds.length);
  const FC = G.fidCenters;
  const C = G.code;
  // a comanda pode estar de lado ou de cabeça para baixo: tenta as 4 posições e fica com a que tem o código certo.
  // Papel de bobina enrola e a foto nunca é perfeita: o código é procurado em volta do lugar esperado (até 4 mm),
  // e cada quadradinho é comparado com o papel logo acima e abaixo dele (sombra não atrapalha).
  type Found = { H: Mat; number: number; version: number; dx: number; dy: number; contrast: number; margin: number; score: number };
  let found: Found | null = null;
  const off = C.size / 2 + 1;
  for (let rot = 0; rot < 4; rot++) {
    const dst = [0, 1, 2, 3].map((i) => [corners[(i + rot) % 4].cx, corners[(i + rot) % 4].cy] as [number, number]);
    let H: Mat;
    try {
      H = homography(FC, dst);
    } catch {
      continue;
    }
    const black = discMean(g, H, FC[0][0], FC[0][1], G.fid / 4);
    const paper = Math.max(...G.white.xs.map((x) => discMean(g, H, x, G.white.y, 1.2)));
    if (paper - black < 30) continue;
    // quanto o preto do canto escurece em relação ao papel (o mesmo vale para caneta e impressão)
    const contrast = Math.max(0.3, 1 - black / paper);
    for (let dy = -4; dy <= 4.001; dy += 0.3) {
      for (let dx = -2; dx <= 2.001; dx += 0.4) {
        // posições -2 a 17: branco, ponta preta, 16 quadradinhos, ponta preta, branco
        const vals = Array.from({ length: CODE_BITS + 4 }, (_, j) => {
          const x = C.x0 + (j - 2) * C.step + dx;
          const y = C.y + dy;
          const w = Math.max(discMean(g, H, x, y - off, 0.6), discMean(g, H, x, y + off, 0.6), 1);
          return (1 - discMean(g, H, x, y, C.size * 0.275) / w) / contrast;
        });
        if (vals[0] > 0.5 || vals[1] < 0.5 || vals[CODE_BITS + 2] < 0.5 || vals[CODE_BITS + 3] > 0.5) continue;
        const code = decode(vals.slice(2, CODE_BITS + 2).map((v) => (v > 0.5 ? 1 : 0)));
        if (!code) continue;
        const margin = Math.min(...vals.map((v) => Math.abs(v - 0.5)));
        if (margin < 0.12) continue;
        const score = margin + (code.version === config.version ? 1 : 0) - Math.abs(dy) * 0.01 - Math.abs(dx) * 0.01;
        if (!found || score > found.score) found = { H, ...code, dx, dy, contrast, margin, score };
      }
    }
  }
  if (!found) throw new ReadError('Não consegui ler o número da comanda. Deixe a comanda bem esticada, sem sombra do celular em cima, e tente de novo.');
  const { H, number, version, contrast } = found;
  if (version !== config.version)
    throw new ReadError(`A comanda Nº ${number} foi impressa com um modelo antigo. Imprima as comandas de novo com o modelo atual.`);

  const { hasValue, value: V, items: I, bubbleR } = G;
  const R = bubbleR;
  /**
   * Quanto a bolinha está pintada: cada ponto de dentro é comparado com o papel logo do lado de fora, na mesma
   * direção. Assim a borda de uma sombra passando pela bolinha não parece tinta.
   */
  const ink = (x: number, y: number) => {
    let sum = 0;
    let n = 0;
    const at = (r: number, t: number) => {
      const [u, v] = project(H, x + r * Math.cos(t), y + r * Math.sin(t));
      return sample(g, u, v);
    };
    for (let k = 0; k < 12; k++) {
      const t = (k / 12) * Math.PI * 2;
      const out = Math.max(1, at(R + 0.8, t), at(R + 1.1, t));
      for (const r of [R * 0.3, R * 0.6]) {
        sum += Math.max(0, 1 - at(r, t) / out);
        n++;
      }
    }
    return Math.max(0, Math.min(1, sum / n / contrast));
  };
  /** quão bem uma fileira de bolinhas cai em cima dos círculos impressos (contorno escuro, papel claro em volta) */
  const ringAt = (x: number, y: number, r: number) => {
    let sum = 0;
    for (let k = 0; k < 16; k++) {
      const t = (k / 16) * Math.PI * 2;
      const [u, v] = project(H, x + r * Math.cos(t), y + r * Math.sin(t));
      sum += sample(g, u, v);
    }
    return sum / 16;
  };
  const rowFit = (xs: number[], y: number, dx: number, dy: number) => xs.reduce((n, x) => n + ringAt(x + dx, y + dy, R + 0.9) - ringAt(x + dx, y + dy, R), 0);
  // cada fileira é encaixada nos seus círculos, de cima para baixo, partindo do deslocamento achado no código
  type Row = { xs: number[]; y: number; dx: number; dy: number };
  const rows: Row[] = [
    ...V.rowsY.map((y) => ({ xs: Array.from({ length: 10 }, (_, d) => V.x0 + d * V.step), y, dx: 0, dy: 0 })),
    ...I.rowsY.map((y) => ({ xs: ITEM_QTY.map((_, k) => I.x0 + k * I.step), y, dx: 0, dy: 0 })),
  ];
  let prev = { dx: found.dx, dy: found.dy };
  rows.forEach((row, i) => {
    const span = i === 0 ? 3.5 : 1.6;
    let best = { dx: prev.dx, dy: prev.dy, fit: -Infinity };
    for (let dy = prev.dy - span; dy <= prev.dy + span + 1e-9; dy += 0.25) {
      for (let dx = prev.dx - 1.5; dx <= prev.dx + 1.5 + 1e-9; dx += 0.5) {
        const fit = rowFit(row.xs, row.y, dx, dy);
        if (fit > best.fit) best = { dx, dy, fit };
      }
    }
    row.dx = best.dx;
    row.dy = best.dy;
    prev = best;
  });
  const at = (row: Row, k: number): [number, number] => [row.xs[k] + row.dx, row.y + row.dy];
  const valueRows = rows.slice(0, V.rowsY.length);
  const itemRows = rows.slice(V.rowsY.length);

  const valueInk = valueRows.map((row) => row.xs.map((_, d) => ink(...at(row, d))));
  const itemInk = itemRows.map((row) => row.xs.map((_, k) => ink(...at(row, k))));
  // bolinha vazia de referência: a maioria está vazia, então um valor baixo do conjunto
  const all = [...valueInk.flat(), ...itemInk.flat()].sort((p, q) => p - q);
  const base = all.length ? all[Math.floor(all.length * 0.25)] : 0;
  const marked = (v: number) => v >= base + 0.28;

  const warnings: string[] = [];
  let valueCents: number | null = null;
  const marks: [number, number][] = [];
  if (hasValue) {
    let any = false;
    let cents = 0;
    valueInk.forEach((row, r) => {
      const order = row.map((v, d) => [v, d] as const).sort((p, q) => q[0] - p[0]);
      if (!marked(order[0][0])) return;
      any = true;
      if (marked(order[1][0])) warnings.push(`Valor: mais de um número pintado em "${VALUE_ROWS[r]}". Confira.`);
      cents += order[0][1] * VALUE_MULT[r];
      marks.push(at(valueRows[r], order[0][1]));
    });
    if (any) valueCents = cents;
  }
  const quantities = itemInk.map((row, i) =>
    row.reduce((n, v, k) => {
      if (!marked(v)) return n;
      marks.push(at(itemRows[i], k));
      return n + ITEM_QTY[k];
    }, 0),
  );

  // comanda endireitada (3 px por mm), com as marcações lidas
  const S = 3;
  const out = document.createElement('canvas');
  out.width = Math.round(G.W * S);
  out.height = Math.round(G.H * S);
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(out.width, out.height);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const [u, v] = project(H, x / S, y / S);
      const c = sample(g, u, v);
      const o = (y * out.width + x) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = c;
      img.data[o + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  octx.strokeStyle = '#16a34a';
  octx.lineWidth = 3;
  for (const [x, y] of marks) {
    octx.beginPath();
    octx.arc(x * S, y * S, (bubbleR + 1) * S, 0, Math.PI * 2);
    octx.stroke();
  }
  const previewUrl = out.toDataURL('image/jpeg', 0.8);

  // foto guardada: a original, reduzida
  const small = document.createElement('canvas');
  const k = Math.min(1, 1200 / Math.max(canvas.width, canvas.height));
  small.width = Math.round(canvas.width * k);
  small.height = Math.round(canvas.height * k);
  small.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height);
  const photoUrl = small.toDataURL('image/jpeg', 0.7);

  return { number, version, valueCents, quantities, warnings, previewUrl, photoUrl };
}
