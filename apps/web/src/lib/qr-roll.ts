import QRCode from 'qrcode';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Cartaz do QR Code para a impressora térmica de 80 mm: preto no branco, sem foto nem fundo colorido
 * (que saem manchados), com o passo a passo e a saída para o celular que não lê QR Code.
 */
export async function qrRollHtml(o: { name: string; storeName?: string; title: string; link: string; shownLink: string; whatsapp?: string }) {
  const svg = await QRCode.toString(o.link, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
  const shown = o.shownLink.replace(/^https?:\/\//, '');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>QR Code do cardápio (80 mm)</title><style>
    @page { size: portrait; margin: 4mm }
    * { box-sizing: border-box }
    body { width: 72mm; margin: 0 auto; color: #000; background: #fff; font: 14px/1.3 Arial, Helvetica, sans-serif; text-align: center }
    .card { border: 1mm solid #000; border-radius: 4mm; padding: 4mm 3mm; break-inside: avoid }
    .name { font-size: 19px; font-weight: 700; overflow-wrap: anywhere } .unit { font-size: 14px }
    .title { margin: 2mm 0 4mm; font-size: 29px; font-weight: 900; line-height: 1.05; text-transform: uppercase; overflow-wrap: anywhere }
    svg { display: block; width: 54mm; height: 54mm; margin: 0 auto; shape-rendering: crispEdges }
    ol { list-style: none; margin: 4mm 0 0; padding: 0; text-align: left; font-size: 16px; font-weight: 700 }
    li { margin-top: 1.2mm; padding-left: 6mm; text-indent: -6mm } li b { display: inline-block; width: 6mm; text-indent: 0 }
    .alt { margin-top: 4mm; border-top: 0.5mm dashed #000; padding-top: 3mm; font-size: 14px }
    .alt strong { display: block; font-size: 17px; overflow-wrap: anywhere }
    .alt p { margin: 0 0 2mm } .alt p:last-child { margin: 0 }
    .tip { width: 100vw; margin: 0 0 12px calc(50% - 50vw); padding: 12px 16px; background: #f4f4f5; text-align: left } @media print { .tip { display: none } }
  </style></head><body>
  <p class="tip"><b>Na janela de impressão:</b> escolha a impressora de cupom, papel 80 mm e escala 100%.</p>
  <div class="card">
    <div class="name">${esc(o.name)}</div>${o.storeName ? `<div class="unit">${esc(o.storeName)}</div>` : ''}
    <div class="title">${esc(o.title)}</div>
    ${svg}
    <ol><li><b>1</b>Abra a câmera do celular</li><li><b>2</b>Aponte para o quadrado</li><li><b>3</b>Toque no link que aparecer</li></ol>
    <div class="alt">
      <p>A câmera não leu? Digite na internet:<strong>${esc(shown)}</strong></p>
      ${o.whatsapp ? `<p>Ou peça pelo WhatsApp:<strong>${esc(o.whatsapp)}</strong></p>` : ''}
    </div>
  </div>
  <script>window.onload = () => setTimeout(() => window.print(), 150)</script>
  </body></html>`;
}
