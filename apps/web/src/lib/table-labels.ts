import QRCode from 'qrcode';

/**
 * Etiquetas de mesa com o número e o QR Code do cardápio: 10 × 15 cm (etiquetadora) ou impressora de cupom (80 mm).
 * Só preto e branco puros, porque a térmica não faz cinza. Desenhadas em milímetros (viewBox 100 × 150).
 */
export const LABEL_MODELS = [
  { id: 'classico', label: 'Clássico' },
  { id: 'noite', label: 'Noite' },
  { id: 'editorial', label: 'Editorial' },
  { id: 'cantina', label: 'Cantina' },
] as const;
export type LabelModel = (typeof LABEL_MODELS)[number]['id'];
export type LabelPaper = '10x15' | '80mm';

interface LabelData {
  name: string;
  table: number;
  link: string;
}

const CALL = 'Aponte a câmera e veja o cardápio';
// letras que já vêm no Windows e no Mac; nos outros, a serifada do aparelho
const SERIF = "'Palatino Linotype',Palatino,'Book Antiqua',serif";
const DISPLAY = "'Sitka Display',Sitka,'Palatino Linotype',Palatino,serif";
const SANS = "Bahnschrift,'DIN Alternate','Segoe UI',Arial,sans-serif";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const num = (n: number) => +n.toFixed(3);

interface TextStyle {
  font?: string;
  fill?: string;
  weight?: number;
  anchor?: 'start' | 'middle';
  spacing?: number;
  italic?: boolean;
  /** largura máxima: o que passar encolhe (ver fitLabels) */
  max?: number;
}
function text(x: number, y: number, size: number, value: string | number, o: TextStyle = {}) {
  const { font = SERIF, fill = '#000', weight = 400, anchor = 'middle', spacing = 0, italic, max } = o;
  return `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${spacing}" fill="${fill}"${italic ? ' font-style="italic"' : ''}${max ? ` data-max="${max}"` : ''}>${esc(String(value))}</text>`;
}

function qr(link: string, x: number, y: number, size: number) {
  const m = QRCode.create(link, { errorCorrectionLevel: 'M' }).modules;
  const c = size / m.size;
  let d = '';
  for (let row = 0; row < m.size; row++) {
    for (let a = 0; a < m.size; a++) {
      if (!m.get(row, a)) continue;
      let b = a;
      while (b + 1 < m.size && m.get(row, b + 1)) b++;
      const w = num((b - a + 1) * c);
      d += `M${num(x + a * c)} ${num(y + row * c)}h${w}v${num(c)}h${-w}z`;
      a = b;
    }
  }
  return `<path d="${d}" shape-rendering="crispEdges"/>`;
}

const gem = (x: number, y: number, r: number, fill = '#000') => `<path d="M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}z" fill="${fill}"/>`;
const rule = (y: number, half: number, fill = '#000') =>
  `<path d="M${50 - half} ${y}H46M54 ${y}H${50 + half}" stroke="${fill}" stroke-width=".42"/>${gem(50, y, 1.3, fill)}${gem(46.6, y, 0.6, fill)}${gem(53.4, y, 0.6, fill)}`;

/** nome em até três linhas */
function lines(s: string, perLine: number) {
  const out = [''];
  for (const w of s.trim().split(/\s+/)) {
    const last = out[out.length - 1];
    if (last && `${last} ${w}`.length > perLine && out.length < 3) out.push(w);
    else out[out.length - 1] = `${last} ${w}`.trim();
  }
  return out;
}

const DRAW: Record<LabelModel, (d: LabelData) => string> = {
  classico({ name, table, link }) {
    const frame = (a: number, w: number) => {
      const r = 7;
      const b = 100 - a;
      const c = 150 - a;
      return `<path d="M${a + r} ${a}H${b - r}A${r} ${r} 0 0 0 ${b} ${a + r}V${c - r}A${r} ${r} 0 0 0 ${b - r} ${c}H${a + r}A${r} ${r} 0 0 0 ${a} ${c - r}V${a + r}A${r} ${r} 0 0 0 ${a + r} ${a}z" fill="none" stroke="#000" stroke-width="${w}"/>`;
    };
    return (
      frame(4, 1) +
      frame(6, 0.35) +
      [7, 93].flatMap((x) => [7, 143].map((y) => gem(x, y, 1.1))).join('') +
      text(50, 21, 5.4, name.toUpperCase(), { spacing: 1.1, max: 74 }) +
      rule(27, 26) +
      text(50, 36.5, 3.9, 'MESA', { spacing: 2.2 }) +
      text(50, 70, 45, table, { font: DISPLAY, max: 52 }) +
      rule(77, 26) +
      qr(link, 29, 84, 42) +
      text(50, 135.5, 4.1, CALL, { italic: true, max: 76 })
    );
  },

  noite({ name, table, link }) {
    return (
      '<path d="M4 8A4 4 0 0 1 8 4H92A4 4 0 0 1 96 8V62A46 24 0 0 1 4 62z"/>' +
      '<path d="M7 9.5A2.5 2.5 0 0 1 9.5 7H90.5A2.5 2.5 0 0 1 93 9.5V61.5A43 21.6 0 0 1 7 61.5z" fill="none" stroke="#fff" stroke-width=".4"/>' +
      text(50, 20, 5.2, name.toUpperCase(), { fill: '#fff', spacing: 1.2, max: 74 }) +
      rule(26, 20, '#fff') +
      text(50, 36, 3.8, 'MESA', { fill: '#fff', spacing: 2.4 }) +
      text(50, 74, 51, table, { font: DISPLAY, fill: '#fff', max: 62 }) +
      qr(link, 29.5, 94, 41) +
      text(50, 143, 4.1, CALL, { italic: true, max: 84 })
    );
  },

  editorial({ name, table, link }) {
    const left = { font: SANS, anchor: 'start' as const };
    return (
      text(7, 13, 3.6, 'MESA', { ...left, spacing: 1.6, weight: 600 }) +
      '<path d="M23 11.8H93" stroke="#000" stroke-width=".5"/>' +
      text(4, 85, 100, table, { font: DISPLAY, anchor: 'start', max: 87 }) +
      '<path d="M7 97H93" stroke="#000" stroke-width="1.2"/>' +
      qr(link, 54, 104, 39) +
      lines(name, 11)
        .map((l, i) => text(7, 109 + i * 7.2, 6.6, l, { anchor: 'start', max: 42 }))
        .join('') +
      text(7, 133, 3.5, 'Aponte a câmera', left) +
      text(7, 138, 3.5, 'e veja o cardápio', left) +
      '<path d="M7 142.6H29M26.6 140.9L29 142.6L26.6 144.3" fill="none" stroke="#000" stroke-width=".5"/>'
    );
  },

  cantina({ name, table, link }) {
    const c = 4.6;
    let cloth = '';
    for (let r = 0; r < 3; r++) for (let i = r % 2; i < 20; i += 2) for (const y of [4 + r * c, 146 - (r + 1) * c]) cloth += `M${num(4 + i * c)} ${num(y)}h${c}v${c}h${-c}z`;
    return (
      `<path d="${cloth}"/><path d="M4 18.8H96M4 131.2H96" stroke="#000" stroke-width=".7"/>` +
      text(50, 28.4, 7, name, { weight: 700, max: 84 }) +
      '<path d="M13.2 36v9.5a3.3 3.3 0 0 0 2.3 3.1v24.6a1.5 1.5 0 0 0 3 0V48.6a3.3 3.3 0 0 0 2.3-3.1V36h-1.4v8.6h-1.7V36h-1.4v8.6h-1.7V36z"/>' +
      '<path d="M81.6 36c4.4 2.6 5.6 9 5.2 18.4h-2.3v18.8a1.5 1.5 0 0 1-2.9 0z"/>' +
      '<circle cx="50" cy="55" r="22.5" fill="#fff" stroke="#000" stroke-width="1"/><circle cx="50" cy="55" r="18.6"/>' +
      text(50, 47.5, 3.2, 'MESA', { fill: '#fff', spacing: 1.5, weight: 700 }) +
      text(50, 66, 23, table, { fill: '#fff', weight: 700, max: 27 }) +
      qr(link, 31.5, 83, 37) +
      text(50, 127.6, 4.1, CALL, { weight: 700, max: 84 })
    );
  },
};

/** Desenhos prontos, na ordem das mesas. Mede no próprio navegador: nome comprido e número largo encolhem até caber. */
export function drawLabels(o: { model: LabelModel; name: string; link: string; tables: number[]; paper: LabelPaper }): string[] {
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText = 'position:fixed;left:-9999px;top:0;width:378px;visibility:hidden';
  box.innerHTML = o.tables
    .map(
      (table) =>
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 150" style="font-variant-numeric:lining-nums"><rect width="100" height="150" fill="#fff"/>${DRAW[o.model]({ name: o.name, link: o.link, table })}</svg>`,
    )
    .join('');
  document.body.appendChild(box);
  try {
    for (const t of box.querySelectorAll('text')) {
      const attr = (k: string) => Number(t.getAttribute(k));
      // no cupom tudo encolhe: letra pequena em negrito não falha
      if (o.paper === '80mm' && attr('font-size') < 5.6) t.setAttribute('font-weight', '700');
      const wide = t.getComputedTextLength();
      const max = Number(t.dataset.max ?? 0);
      if (max && wide > max) for (const k of ['font-size', 'letter-spacing']) t.setAttribute(k, String(num((attr(k) * max) / wide)));
      // o espaço depois da última letra tira o texto do centro
      if (t.getAttribute('text-anchor') === 'middle') t.setAttribute('x', String(num(attr('x') + attr('letter-spacing') / 2)));
    }
    return [...box.children].map((s) => s.outerHTML);
  } finally {
    box.remove();
  }
}

/** Página para imprimir, uma etiqueta por folha. No cupom vai só "portrait": com medida, o driver da térmica gira o papel. */
export function labelsHtml(labels: string[], paper: LabelPaper, tip = false) {
  const roll = paper === '80mm';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas de mesa</title><style>
    @page { size: ${roll ? 'portrait' : '100mm 150mm'}; margin: 0 }
    * { box-sizing: border-box }
    html { background: #fff } body { margin: 0 auto; width: ${roll ? '72mm' : '100mm'} }
    .label { break-after: page; break-inside: avoid; overflow: hidden; ${roll ? 'padding: 3mm 0' : 'height: 149.9mm'} } .label:last-child { break-after: auto }
    svg { display: block; width: 100% }
    .tip { margin: 0 0 12px; padding: 12px 16px; background: #f4f4f5; font: 14px/1.4 sans-serif } @media print { .tip { display: none } }
  </style></head><body>${
    // só na janela do navegador: o envio direto imprimiria a dica junto
    tip ? `<p class="tip"><b>Na janela de impressão:</b> papel ${roll ? 'de 80 mm' : '10 × 15 cm (100 × 150 mm)'}, orientação Retrato, escala 100% e margens "Nenhuma".</p>` : ''
  }${labels.map((l) => `<div class="label">${l}</div>`).join('')}</body></html>`;
}
