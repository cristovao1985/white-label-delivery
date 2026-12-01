import QRCode from 'qrcode';
import { formatBRL } from '@/lib/api';
import { PAYMENT_LABEL, formatPhone } from '@/lib/orders';
import { getRouteLink, type PublicStop, type PublicStore } from '@/lib/routes';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

interface RouteData {
  store: PublicStore;
  route: { courierName: string | null; departedAt: string | null };
  stops: PublicStop[];
}

/**
 * Folha da rota para entregar ao motoboy (impressora térmica 80 mm ou comum):
 * paradas na ordem, endereço, referência, telefone, valor a cobrar e troco,
 * mais o QR da rota no celular (navegação e "Entreguei").
 */
export async function printRoute(delivery: string | Promise<string>) {
  // abre já no clique (senão o navegador bloqueia a janela) e preenche depois
  const w = window.open('', '_blank', 'width=380,height=760');
  if (!w) return;
  w.document.write('<p style="font:14px sans-serif;padding:16px">Preparando a rota…</p>');
  let html: string;
  try {
    const url = await getRouteLink(await delivery);
    const token = new URL(url).searchParams.get('t') ?? '';
    const r = await fetch(`${API_URL}/public/route/${encodeURIComponent(token)}`);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? 'Não foi possível carregar a rota');
    const data = (await r.json()) as RouteData;
    const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: 'L', margin: 1, width: 320 });
    html = routeHtml(data, qr);
  } catch (e) {
    html = `<p style="font:14px sans-serif;padding:16px;color:#b91c1c">${esc((e as Error).message)}</p>`;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

function routeHtml({ store, route, stops }: RouteData, qr: string) {
  const pending = stops.filter((s) => s.status !== 'cancelled');
  const collect = pending.filter((s) => !s.isPaid && !s.deliveredAt).reduce((n, s) => n + s.totalCents, 0);
  const when = new Date(route.departedAt ?? Date.now()).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  const rows = pending
    .map((s, i) => {
      const a = s.deliveryAddress;
      const change = !s.isPaid && s.changeForCents && s.changeForCents > s.totalCents ? s.changeForCents - s.totalCents : 0;
      const pay = s.isPaid
        ? 'JÁ PAGO - não cobrar'
        : `COBRAR ${formatBRL(s.totalCents)}${s.paymentMethod ? ` (${PAYMENT_LABEL[s.paymentMethod as keyof typeof PAYMENT_LABEL] ?? s.paymentMethod})` : ''}`;
      return `<div class="stop${s.deliveredAt ? ' done' : ''}">
        <div class="head"><span class="n">${i + 1}</span><b>#${s.number} ${esc(s.customerName)}</b><span class="box">${s.deliveredAt ? '✓' : ''}</span></div>
        ${a ? `<div>${esc(a.street)}, ${esc(a.number)}${a.complement ? ` - ${esc(a.complement)}` : ''}</div><div>${esc(a.neighborhood)}</div>` : ''}
        ${a?.reference ? `<div>Ref: ${esc(a.reference)}</div>` : ''}
        ${s.customerPhone ? `<div>Tel: ${esc(formatPhone(s.customerPhone))}</div>` : ''}
        <div class="pay">${esc(pay)}</div>
        ${change ? `<div class="pay">Levar troco: ${esc(formatBRL(change))}</div>` : ''}
        ${s.notes ? `<div>OBS: ${esc(s.notes)}</div>` : ''}
      </div>`;
    })
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>Rota${route.courierName ? ` - ${esc(route.courierName)}` : ''}</title>
  <style>
    @page { size: portrait; margin: 4mm }
    body { font: 13px/1.35 ui-monospace, Menlo, Consolas, monospace; width: 72mm; margin: 0 auto; color: #000 }
    h1 { font-size: 20px; margin: 0; text-align: center } h2 { font-size: 13px; margin: 0 0 6px; text-align: center; font-weight: normal }
    hr { border: 0; border-top: 1px dashed #000; margin: 6px 0 }
    .stop { padding: 6px 0; border-bottom: 1px dashed #000; break-inside: avoid }
    .head { display: flex; align-items: center; gap: 6px; font-size: 14px }
    .n { display: inline-flex; width: 22px; height: 22px; border-radius: 50%; background: #000; color: #fff; align-items: center; justify-content: center; font-weight: bold; flex-shrink: 0 }
    .box { margin-left: auto; width: 16px; height: 16px; border: 1.5px solid #000; flex-shrink: 0; text-align: center; line-height: 16px }
    .pay { font-weight: bold } .done { opacity: .5 }
    .total { font-size: 15px; font-weight: bold; text-align: center; margin: 6px 0 }
    .qr { text-align: center; font-size: 11px; margin-top: 8px } .qr img { display: block; width: 40mm; height: 40mm; margin: 0 auto 4px; image-rendering: pixelated }
  </style></head><body>
  <h1>ROTA DE ENTREGA</h1>
  <h2>${esc(store.displayName || store.name)} · ${esc(store.name)}<br>${route.courierName ? `${esc(route.courierName)} · ` : ''}${esc(when)}</h2>
  <hr><div class="total">${pending.length} ${pending.length === 1 ? 'entrega' : 'entregas'} · cobrar ${esc(formatBRL(collect))}</div><hr>
  ${rows}
  <div class="qr"><img src="${qr}" alt=""><b>No celular:</b> mapa de cada parada<br>e botão "Entreguei"</div>
  <script>window.onload = () => { window.print(); setTimeout(() => window.close(), 300) }</script>
  </body></html>`;
}
