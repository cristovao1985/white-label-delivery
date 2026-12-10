/** Plaquinha de balcão com o QR Code do cardápio, 10 × 15 cm (o painel pede o PNG em /api/arte/qr). */

/** 10 × 15 cm a 300 dpi */
export const QR_CARD = { width: 1181, height: 1772, dpi: 300 };

export type QrCardStyle = 'cor' | 'claro';

export interface QrCardRequest {
  brand: { name: string; primary: string; logoUrl?: string | null };
  /** unidade, quando a empresa tem mais de uma loja */
  storeName?: string;
  title: string;
  subtitle: string;
  /** endereço que vai no QR Code */
  link: string;
  /** endereço escrito embaixo (vazio = não mostra) */
  shownLink?: string;
  /** "cor" = fundo na cor da loja; "claro" = fundo branco, gasta menos tinta */
  style: QrCardStyle;
}

/** Página pronta para imprimir: uma placa em papel 10 × 15 ou três numa folha A4 (duas em pé e uma deitada), com linha de corte. */
export function qrPrintHtml(imageUrl: string, layout: '10x15' | 'a4') {
  const a4 = layout === 'a4';
  // A4 (210 × 297): duas placas lado a lado em cima e uma deitada embaixo
  const spots = a4 ? ['left:5mm;top:20mm', 'left:105mm;top:20mm', 'left:30mm;top:271mm;transform:rotate(-90deg);transform-origin:0 0'] : ['left:0;top:0'];
  const imgs = spots.map((s) => `<img src="${imageUrl}" alt="" style="${s}">`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>QR Code do cardápio</title><style>
    @page { size: ${a4 ? 'A4 portrait' : '100mm 150mm'}; margin: 0 }
    body { margin: 0; font: 14px sans-serif }
    .sheet { position: relative; overflow: hidden; ${a4 ? 'width: 210mm; height: 296mm' : 'width: 100mm; height: 149.9mm'} }
    img { position: absolute; display: block; width: 100mm; height: 150mm; ${a4 ? 'outline: 0.2mm dashed #999; outline-offset: -0.1mm;' : ''} }
    .tip { margin: 0; padding: 12px 16px; background: #f4f4f5; line-height: 1.4 } @media print { .tip { display: none } }
  </style></head><body>
  <p class="tip"><b>Na janela de impressão:</b> escala 100% (tamanho real), margens "Nenhuma" e papel ${a4 ? 'A4' : '10 × 15 cm (100 × 150 mm)'}.</p>
  <div class="sheet">${imgs}</div>
  <script>window.onload = () => setTimeout(() => window.print(), 150)</script>
  </body></html>`;
}
