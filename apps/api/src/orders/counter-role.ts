import { ForbiddenException } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import type { Trx } from '../db/database.service';
import type { OrderStatus, OrderType, PaymentMethod } from '../db/types';
import type { ManualOrderDto } from './manual-order.dto';

/*
 * Perfil Balcão: lança pedidos e soma itens. Receber, dar desconto, tirar item já lançado,
 * despachar entrega, concluir e cancelar são do caixa (atendente, gerente ou dono).
 */
export const isCounter = (user: AuthUser) => user.role === 'counter';

const OWN_CHANNELS = ['counter', 'phone', 'whatsapp', 'instagram', 'facebook'];

/** Pedido novo do balcão: sai sem pagamento, desconto nem taxa alterada (o que vier no envio é ignorado). */
export function counterNewOrder(dto: ManualOrderDto): ManualOrderDto {
  return {
    ...dto,
    channel: OWN_CHANNELS.includes(dto.channel) ? dto.channel : 'counter',
    externalDisplayId: undefined,
    paymentMethod: null,
    changeForCents: undefined,
    isPaid: undefined,
    discountCents: undefined,
    pointsRewardId: undefined,
    extraFeeCents: undefined,
    deliveryFeeCents: undefined,
    serviceFee: dto.serviceFee === false ? undefined : dto.serviceFee,
  };
}

type CurrentOrder = {
  type: OrderType;
  paymentMethod: PaymentMethod | null;
  isPaid: boolean;
  externalId: string | null;
  externalDisplayId: string | null;
  discountCents: number;
  extraFeeCents: number;
  serviceFeeCents: number;
};

/** Edição pelo balcão: os valores combinados no pedido ficam como estão; só entram itens. */
export function counterEdit(order: CurrentOrder, dto: ManualOrderDto): ManualOrderDto {
  if (order.type === 'delivery') throw new ForbiddenException('Pedido de entrega: peça ao caixa para alterar');
  if (order.externalId) throw new ForbiddenException('Pedido de outra plataforma: peça ao caixa para alterar');
  if (order.isPaid) throw new ForbiddenException('Este pedido já foi pago. Lance um pedido novo ou fale com o caixa.');
  if (order.paymentMethod === 'tab') throw new ForbiddenException('Este pedido está no fiado: peça ao caixa para alterar');
  return {
    ...counterNewOrder(dto),
    type: order.type,
    externalDisplayId: order.externalDisplayId ?? undefined,
    paymentMethod: order.paymentMethod as ManualOrderDto['paymentMethod'],
    isPaid: false,
    discountCents: order.discountCents,
    extraFeeCents: order.extraFeeCents,
    serviceFee: order.serviceFeeCents > 0,
  };
}

/** Quanto há de cada item (mesmo produto e mesmas opções). "Valor na hora" conta também o valor. */
export async function launchedItems(trx: Trx, orderId: string) {
  const rows = await trx
    .selectFrom('orderItems as i')
    .leftJoin('products as p', 'p.id', 'i.productId')
    .select([
      'i.quantity',
      'i.totalCents',
      'p.openPrice',
      sql<string>`concat_ws('|', coalesce(i.product_id::text, i.name), i.pizza::text,
        (select string_agg(x.group_name || ':' || x.name || ':' || x.quantity, ';' order by x.group_name, x.name) from order_item_options x where x.order_item_id = i.id))`.as('sig'),
    ])
    .where('i.orderId', '=', orderId)
    .execute();
  const items = new Map<string, { quantity: number; openCents: number }>();
  for (const r of rows) {
    const cur = items.get(r.sig) ?? { quantity: 0, openCents: 0 };
    items.set(r.sig, { quantity: cur.quantity + r.quantity, openCents: cur.openCents + (r.openPrice ? r.totalCents : 0) });
  }
  return items;
}

/** O balcão só soma: nada do que já estava no pedido pode sumir nem diminuir. */
export async function assertOnlyAdded(trx: Trx, orderId: string, before: Awaited<ReturnType<typeof launchedItems>>) {
  const after = await launchedItems(trx, orderId);
  for (const [sig, old] of before) {
    const now = after.get(sig);
    if (!now || now.quantity < old.quantity - 1e-6 || now.openCents < old.openCents) {
      throw new ForbiddenException('Item já lançado não pode ser tirado nem diminuído pelo balcão. Peça ao caixa.');
    }
  }
}

const OPEN: OrderStatus[] = ['placed', 'preparing', 'dispatch'];

export function assertCounterMove(order: { status: OrderStatus; type: OrderType }, to: OrderStatus) {
  if (to === 'cancelled') throw new ForbiddenException('O balcão não cancela pedidos: peça ao caixa');
  if (!OPEN.includes(order.status) || !OPEN.includes(to)) throw new ForbiddenException('Receber e concluir o pedido é com o caixa');
  if (order.type === 'delivery' && (to === 'dispatch' || order.status === 'dispatch')) throw new ForbiddenException('Despachar a entrega é com o caixa');
}
