import { PAYMENT_LABEL, type OrderDetail } from './orders';

const brl = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;

/**
 * Aviso ao cliente do pedido lançado pela equipe na janela do WhatsApp.
 * Começa igual ao do robô ("Pedido #… enviado para a loja"): é assim que ele sabe que o pedido já existe.
 */
export function orderNotice(o: OrderDetail) {
  const a = o.deliveryAddress;
  const minutes = o.estimatedDeliveryAt && !o.scheduledFor ? Math.round((new Date(o.estimatedDeliveryAt).getTime() - new Date(o.placedAt).getTime()) / 60_000) : 0;
  const change = o.paymentMethod === 'cash' && o.changeForCents ? `, troco para ${brl(o.changeForCents)}` : '';
  const extra = (o.serviceFeeCents ?? 0) + (o.extraFeeCents ?? 0);
  return [
    `Pedido #${o.number} enviado para a loja!`,
    '',
    ...o.items.flatMap((i) => [
      `${i.soldByWeight ? `${i.quantity * 100} g de` : `${i.quantity}x`} ${i.name}: ${brl(i.totalCents)}`,
      ...i.options.map((x) => `   ${x.quantity > 1 ? `${x.quantity}x ` : ''}${x.name}`),
      ...(i.notes ? [`   Obs.: ${i.notes}`] : []),
    ]),
    '',
    ...(o.deliveryFeeCents ? [`Entrega: ${brl(o.deliveryFeeCents)}`] : []),
    ...(extra ? [`Taxa: ${brl(extra)}`] : []),
    ...(o.discountCents ? [`Desconto: -${brl(o.discountCents)}`] : []),
    `Total: ${brl(o.totalCents)}`,
    ...(o.paymentMethod ? [`Pagamento: ${PAYMENT_LABEL[o.paymentMethod]}${change}${o.isPaid ? ' (pago)' : ''}`] : []),
    ...(a ? [`Entregar em: ${[`${a.street}, ${a.number}`, a.complement, a.neighborhood, a.reference].filter(Boolean).join(', ')}`] : o.type === 'pickup' ? ['Retirada na loja'] : []),
    ...(minutes > 0 && o.type !== 'dine_in' ? [`Previsão: cerca de ${minutes} min para ${a ? 'chegar' : 'retirar'}.`] : []),
  ].join('\n');
}
