/**
 * Papel pronto para impressora térmica: o mesmo HTML que o navegador imprimiria vira imagem em preto e branco e segue
 * em ESC/POS. Como imagem, acento, letra grande, QR e código de barras saem iguais em qualquer marca.
 */
const DOTS_PER_MM = 8; // 203 dpi, o padrão das térmicas
const CSS_PX_PER_MM = 96 / 25.4;
const BAND = 128;

export type PaperMm = 58 | 80;
/** largura que imprime, menor que a do papel */
const PRINT_MM: Record<PaperMm, number> = { 58: 48, 80: 72 };

export async function htmlToEscPos(html: string, paper: PaperMm = 80): Promise<Uint8Array> {
  const canvas = await render(html, PRINT_MM[paper]);
  return encode(canvas);
}

async function render(html: string, widthMm: number) {
  const width = widthMm * CSS_PX_PER_MM;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-9999px;top:0;width:${width}px;height:10px;border:0;visibility:hidden`;
  try {
    await new Promise<void>((ok) => {
      frame.onload = () => ok();
      // sem scripts: aqui só interessa o desenho
      frame.setAttribute('sandbox', 'allow-same-origin');
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
    const doc = frame.contentDocument!;
    await Promise.all([...doc.images].map((i) => i.decode().catch(() => undefined)));
    doc.querySelectorAll('script').forEach((s) => s.remove());
    doc.body.style.width = `${width}px`;
    doc.body.style.margin = '0';
    const height = Math.ceil(doc.body.getBoundingClientRect().height) + 2;
    const style = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n');
    const body = new XMLSerializer().serializeToString(doc.body);
    const w = widthMm * DOTS_PER_MM;
    const h = Math.ceil((height / CSS_PX_PER_MM) * DOTS_PER_MM);
    const css = new XMLSerializer().serializeToString(document.createTextNode(style));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css}</style>${body}</div></foreignObject></svg>`;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    return canvas;
  } finally {
    frame.remove();
  }
}

function encode(canvas: HTMLCanvasElement) {
  const { width: w, height: h } = canvas;
  const px = canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  const row = w / 8;
  const out: number[] = [0x1b, 0x40]; // começa do zero
  for (let top = 0; top < h; top += BAND) {
    const rows = Math.min(BAND, h - top);
    out.push(0x1d, 0x76, 0x30, 0, row & 255, row >> 8, rows & 255, rows >> 8);
    for (let y = top; y < top + rows; y++) {
      for (let x = 0; x < w; x += 8) {
        let byte = 0;
        for (let b = 0; b < 8; b++) {
          const i = (y * w + x + b) * 4;
          if (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114 < 150) byte |= 0x80 >> b;
        }
        out.push(byte);
      }
    }
  }
  out.push(0x1b, 0x64, 3, 0x1d, 0x56, 66, 0); // três linhas e corta
  return Uint8Array.from(out);
}
