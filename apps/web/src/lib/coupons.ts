export type CouponType = 'percent' | 'fixed' | 'free_delivery';

/** Cupom aplicado na finalização (a regra vem da API para recalcular quando o pedido muda). */
export interface AppliedCoupon {
  code: string;
  description: string | null;
  type: CouponType;
  value: number;
  maxDiscountCents: number | null;
  minOrderCents: number;
  discountCents: number;
}

/** Cupom público que a loja mostra no catálogo. */
export interface PublicCoupon {
  code: string;
  description: string | null;
  summary: string;
  endsAt: string | null;
}

/** Mesma conta da API: o valor que vale é o que a API calcula ao gravar o pedido. */
export function couponDiscount(c: Pick<AppliedCoupon, 'type' | 'value' | 'maxDiscountCents'>, subtotalCents: number, deliveryFeeCents: number) {
  if (c.type === 'free_delivery') return deliveryFeeCents;
  if (c.type === 'fixed') return Math.min(c.value, subtotalCents);
  const pct = Math.round((subtotalCents * c.value) / 100);
  return Math.min(pct, c.maxDiscountCents ?? pct, subtotalCents);
}

/** Por que o cupom aplicado não vale com o pedido como está agora (null = vale). */
export function couponProblem(c: AppliedCoupon, subtotalCents: number, deliveryFeeCents: number, orderType: string) {
  if (subtotalCents < c.minOrderCents) return `Pedido mínimo de ${(c.minOrderCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} para este cupom`;
  if (c.type === 'free_delivery' && orderType !== 'delivery') return 'Cupom de frete grátis vale só para entrega';
  if (couponDiscount(c, subtotalCents, deliveryFeeCents) <= 0) return c.type === 'free_delivery' ? 'Escolha o bairro para aplicar o frete grátis' : 'Este cupom não dá desconto neste pedido';
  return null;
}
