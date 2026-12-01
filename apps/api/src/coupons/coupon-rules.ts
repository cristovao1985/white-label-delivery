import { UnprocessableEntityException } from '@nestjs/common';
import { sql } from 'kysely';
import type { Trx } from '../db/database.service';

export type CouponType = 'percent' | 'fixed' | 'free_delivery';

export interface CouponCheck {
  storeId: string;
  code: string;
  subtotalCents: number;
  deliveryFeeCents: number;
  orderType: 'delivery' | 'pickup' | 'dine_in';
  /** só dígitos; sem telefone (prévia), as regras por cliente ficam para a hora do pedido */
  phone?: string | null;
  /** ao gravar o pedido: trava o cupom para dois pedidos simultâneos não passarem do limite */
  lock?: boolean;
}

export interface AppliedCoupon {
  id: string;
  code: string;
  description: string | null;
  type: CouponType;
  value: number;
  maxDiscountCents: number | null;
  minOrderCents: number;
  discountCents: number;
}

const brl = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
export const normalizeCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '');

const fail = (message: string): never => {
  throw new UnprocessableEntityException({ message, field: 'coupon' });
};

/** Desconto de um cupom sobre o pedido (nunca maior que o subtotal ou a taxa de entrega). */
export function couponDiscount(
  c: { type: CouponType; value: number; maxDiscountCents: number | null },
  subtotalCents: number,
  deliveryFeeCents: number,
) {
  if (c.type === 'free_delivery') return deliveryFeeCents;
  if (c.type === 'fixed') return Math.min(c.value, subtotalCents);
  const pct = Math.round((subtotalCents * c.value) / 100);
  return Math.min(pct, c.maxDiscountCents ?? pct, subtotalCents);
}

/**
 * Confere todas as regras do cupom e calcula o desconto. Lança erro com a mensagem para o cliente.
 * Usado na prévia ("Aplicar") e de novo ao gravar o pedido, sempre no servidor.
 */
export async function evaluateCoupon(trx: Trx, input: CouponCheck): Promise<AppliedCoupon> {
  const code = normalizeCode(input.code);
  if (!code) fail('Informe o código do cupom');

  let q = trx
    .selectFrom('coupons')
    .select([
      'id',
      'code',
      'description',
      'type',
      'value',
      'maxDiscountCents',
      'minOrderCents',
      'startsAt',
      'endsAt',
      'usageLimit',
      'perCustomerLimit',
      'firstOrderOnly',
      'storeIds',
      'isActive',
    ])
    .where('code', '=', code);
  if (input.lock) q = q.forUpdate();
  const c = await q.executeTakeFirst();

  if (!c || !c.isActive) return fail('Cupom inválido');
  if (c.storeIds?.length && !c.storeIds.includes(input.storeId)) return fail('Este cupom não vale nesta loja');
  const now = new Date();
  if (c.startsAt && c.startsAt > now) return fail('Este cupom ainda não está valendo');
  if (c.endsAt && c.endsAt <= now) return fail('Este cupom expirou');
  if (input.subtotalCents < c.minOrderCents) return fail(`Pedido mínimo de ${brl(c.minOrderCents)} para este cupom`);
  if (c.type === 'free_delivery' && input.orderType !== 'delivery') return fail('Cupom de frete grátis vale só para entrega');
  if (c.type === 'free_delivery' && input.deliveryFeeCents === 0) return fail('Este pedido já não tem taxa de entrega');

  const used = sql<boolean>`o.status <> 'cancelled'`;
  if (c.usageLimit) {
    const { n } = await trx
      .selectFrom('orders as o')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('o.couponId', '=', c.id)
      .where(used)
      .executeTakeFirstOrThrow();
    if (Number(n) >= c.usageLimit) return fail('Este cupom esgotou');
  }

  if (input.phone) {
    if (c.perCustomerLimit) {
      const { n } = await trx
        .selectFrom('orders as o')
        .select((eb) => eb.fn.countAll<string>().as('n'))
        .where('o.couponId', '=', c.id)
        .where('o.customerPhone', '=', input.phone)
        .where(used)
        .executeTakeFirstOrThrow();
      if (Number(n) >= c.perCustomerLimit) return fail(c.perCustomerLimit === 1 ? 'Você já usou este cupom' : 'Você já usou este cupom o máximo de vezes');
    }
    if (c.firstOrderOnly) {
      const prev = await trx.selectFrom('orders as o').select('o.id').where('o.customerPhone', '=', input.phone).where(used).limit(1).executeTakeFirst();
      if (prev) return fail('Este cupom vale só para o primeiro pedido');
    }
  }

  const discountCents = couponDiscount(c, input.subtotalCents, input.deliveryFeeCents);
  if (discountCents <= 0) return fail('Este cupom não dá desconto neste pedido');
  return { id: c.id, code: c.code, description: c.description, type: c.type, value: c.value, maxDiscountCents: c.maxDiscountCents, minOrderCents: c.minOrderCents, discountCents };
}

/** Resumo legível da regra ("10% até R$ 15 · pedido mínimo R$ 50"). */
export function describeCoupon(c: { type: CouponType; value: number; maxDiscountCents: number | null; minOrderCents: number; firstOrderOnly: boolean }) {
  const parts = [
    c.type === 'percent'
      ? `${c.value}% de desconto${c.maxDiscountCents ? ` (até ${brl(c.maxDiscountCents)})` : ''}`
      : c.type === 'fixed'
        ? `${brl(c.value)} de desconto`
        : 'Frete grátis',
  ];
  if (c.minOrderCents) parts.push(`pedido mínimo ${brl(c.minOrderCents)}`);
  if (c.firstOrderOnly) parts.push('só no primeiro pedido');
  return parts.join(' · ');
}
