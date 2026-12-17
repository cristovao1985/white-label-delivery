import { formatBRL } from '@/lib/api';
import { CATEGORY_LABEL, moneyParts, movementsByCategory, when, type AtClosing, type CashMovement, type CashRegister, type CashSummary } from '@/lib/cash';
import { TAB_METHOD_LABEL } from '@/lib/customers';
import { CHANNEL, PAYMENT_LABEL, type OrderChannel } from '@/lib/orders';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const money = (c: number) => esc(formatBRL(c));
const row = (label: string, cents: number, cls = '', sign = '') => `<div class="row ${cls}"><span>${esc(label)}</span><span>${sign}${money(cents)}</span></div>`;

/**
 * Relatório do caixa para imprimir (térmica 80 mm ou comum):
 * faturamento e sua composição, por pagamento e plataforma, a conta da gaveta,
 * sangrias e reforços e espaço para assinatura.
 */
export function printCash(storeName: string, reg: CashRegister, s: CashSummary, movements: CashMovement[], atClosing?: AtClosing | null) {
  const w = window.open('', '_blank', 'width=380,height=760');
  if (!w) return;
  const counted = reg.countedCashCents;
  const diff = counted != null ? counted - s.expectedCashCents : null;
  const cats = movementsByCategory(movements);
  const where = moneyParts(s);
  const pay = (p: string | null) => (p ? (PAYMENT_LABEL[p as keyof typeof PAYMENT_LABEL] ?? p) : 'Sem forma de pagamento');
  const lines = (list: { label: string; orders: number; totalCents: number }[]) =>
    list.map((x) => row(`${x.label} (${x.orders})`, x.totalCents)).join('') || '<div>Nenhum pedido</div>';

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Caixa ${esc(when(reg.openedAt))}</title>
  <style>
    @page { size: portrait; margin: 4mm }
    body { font: 12px/1.35 ui-monospace, Menlo, Consolas, monospace; width: 72mm; margin: 0 auto; color: #000 }
    h1 { font-size: 18px; margin: 0; text-align: center } h2 { font-size: 12px; margin: 0 0 6px; text-align: center; font-weight: normal }
    h3 { font-size: 12px; margin: 4px 0 2px; text-transform: uppercase }
    hr { border: 0; border-top: 1px dashed #000; margin: 6px 0 }
    .row { display: flex; justify-content: space-between; gap: 8px } .sub { padding-left: 10px; font-size: 11px }
    .tot { font-weight: bold; border-top: 1px solid #000; margin-top: 2px; padding-top: 2px }
    .big { font-size: 15px; font-weight: bold } .note { font-size: 11px }
    .sign { margin-top: 28px; border-top: 1px solid #000; text-align: center; font-size: 11px; padding-top: 2px }
  </style></head><body>
  <h1>${reg.closedAt ? 'FECHAMENTO DE CAIXA' : 'CAIXA (PARCIAL)'}</h1>
  <h2>${esc(storeName)}<br>Aberto ${esc(when(reg.openedAt))}${reg.openedByName ? ` · ${esc(reg.openedByName)}` : ''}${
    reg.closedAt ? `<br>Fechado ${esc(when(reg.closedAt))}${reg.closedByName ? ` · ${esc(reg.closedByName)}` : ''}` : `<br>Impresso ${esc(when(new Date().toISOString()))}`
  }</h2>
  ${atClosing ? `<div class="note">Recalculado: pedidos mudaram após o fechamento. No fechamento: faturamento ${money(atClosing.salesCents)}, gaveta ${money(atClosing.expectedCashCents)}.</div>` : ''}
  <hr>
  ${row('TOTAL DO CAIXA', where.totalCents, 'big')}
  <div class="note">${where.tabSoldCents || where.received.length ? 'fundo + vendas sem o fiado + fiado recebido + reforços - sangrias' : 'fundo + faturamento + reforços - sangrias'}</div>
  <h3>Onde está o dinheiro</h3>
  ${where.parts.map((p) => row(p.label || pay(p.paymentMethod), p.cents)).join('')}
  ${where.tabSoldCents ? `<div class="note">Vendido no fiado, fora do total: ${money(where.tabSoldCents)}</div>` : ''}
  ${where.received.length ? `<hr><h3>Fiado recebido</h3>${where.received.map((t) => row(`${TAB_METHOD_LABEL[t.method]} (${t.payments})`, t.totalCents)).join('')}` : ''}
  <hr>
  ${row('FATURAMENTO', s.salesCents, 'big')}
  <div class="note">${s.orders} pedido(s), sem cancelados</div>
  ${
    s.itemsCents != null
      ? row('Produtos', s.itemsCents, 'sub') +
        (s.deliveryFeeCents ? row('Taxas de entrega', s.deliveryFeeCents, 'sub', '+ ') : '') +
        (s.serviceFeeCents ? row('Taxa de serviço', s.serviceFeeCents, 'sub', '+ ') : '') +
        (s.extraFeeCents ? row('Taxas extras', s.extraFeeCents, 'sub', '+ ') : '') +
        (s.discountCents ? row('Descontos', s.discountCents, 'sub', '- ') : '')
      : ''
  }
  ${row('Já recebido', s.salesCents - s.unpaid.totalCents)}
  ${s.unpaid.orders ? row(`A receber (${s.unpaid.orders})`, s.unpaid.totalCents) : ''}
  ${s.cancelled.orders ? row(`Cancelados (${s.cancelled.orders}), fora`, s.cancelled.totalCents) : ''}
  ${s.earlyOrders ? `<div class="note">Inclui ${s.earlyOrders} pedido(s) de antes da abertura</div>` : ''}
  ${s.inProgress ? `<div class="note">${s.inProgress} pedido(s) em andamento</div>` : ''}
  <hr><h3>Por forma de pagamento</h3>
  ${lines(s.byPayment.map((p) => ({ label: pay(p.paymentMethod), orders: p.orders, totalCents: p.totalCents })))}
  <hr><h3>Por plataforma</h3>
  ${lines(s.byChannel.map((c) => ({ label: CHANNEL[c.channel as OrderChannel]?.label ?? c.channel, orders: c.orders, totalCents: c.totalCents })))}
  <hr><h3>Dinheiro na gaveta</h3>
  ${row('Fundo de troco', s.openingCents)}
  ${row('Vendas em dinheiro', s.cashSalesCents, '', '+ ')}
  ${s.cashUnpaidCents ? row('dessas, não pagas', s.cashUnpaidCents, 'sub') : ''}
  ${s.depositsCents ? row('Reforços', s.depositsCents, '', '+ ') : ''}
  ${cats.filter((x) => x.kind === 'deposit').map((x) => row(`${CATEGORY_LABEL[x.category]} (${x.count})`, x.cents, 'sub')).join('')}
  ${s.withdrawalsCents ? row('Sangrias', s.withdrawalsCents, '', '- ') : ''}
  ${cats.filter((x) => x.kind === 'withdrawal').map((x) => row(`${CATEGORY_LABEL[x.category]} (${x.count})`, x.cents, 'sub')).join('')}
  ${row('Esperado', s.expectedCashCents, 'tot')}
  ${counted != null ? row('Contado', counted) + row(diff === 0 ? 'Diferença: bateu' : diff! > 0 ? 'Sobrou' : 'Faltou', Math.abs(diff!), 'big') : ''}
  ${
    movements.length
      ? `<hr><h3>Sangrias e reforços</h3>${movements
          .map(
            (m) =>
              `<div class="row"><span>${esc(when(m.createdAt).split(' às ')[1] ?? '')} ${m.kind === 'withdrawal' ? 'Sangria' : 'Reforço'} ${esc(CATEGORY_LABEL[m.category])}${
                m.courierName || m.waiterName ? `: ${esc(m.courierName ?? m.waiterName ?? '')}` : ''
              }</span><span>${m.kind === 'withdrawal' ? '- ' : '+ '}${money(m.amountCents)}</span></div>${m.description ? `<div class="sub">${esc(m.description)}</div>` : ''}`,
          )
          .join('')}`
      : ''
  }
  ${reg.closingNotes ? `<hr><div class="note">Obs.: ${esc(reg.closingNotes)}</div>` : ''}
  <div class="sign">Assinatura do responsável</div>
  <script>window.onload = () => { window.print(); setTimeout(() => window.close(), 300) }</script>
  </body></html>`;
  w.document.open();
  w.document.write(html);
  w.document.close();
}
