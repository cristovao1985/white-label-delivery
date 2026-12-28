import { UnprocessableEntityException } from '@nestjs/common';
import { sql } from 'kysely';
import { customerByPhone } from '../common/customers';
import type { PricedItem, PricingData } from '../catalog/pricing';
import type { Trx } from '../db/database.service';
import { photoPath } from '../photos/photo-path';

/**
 * Programa de pontos da marca. O extrato (points_entries) é mantido pelo banco a partir do pedido
 * (função sync_order_points): concluído e pago soma, cancelado ou reaberto devolve.
 */
export type RewardKind = 'discount' | 'product' | 'free_delivery';

const brl = (c: number) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
const refused = (message: string) => new UnprocessableEntityException({ statusCode: 422, code: 'PREMIO_INDISPONIVEL', field: 'points', message });

export function activePoints(trx: Trx) {
  return trx
    .selectFrom('pointsPrograms')
    .select(['pointsPerReal', 'welcomePoints', 'validDays', 'countStoreOrders', 'startsAt'])
    .where('isActive', '=', true)
    .executeTakeFirst()
    .then((p) => p ?? null);
}

/** Saldo para usar (o banco já desconta o que venceu). */
export async function pointsBalance(trx: Trx, customerId: string) {
  const { rows } = await sql<{ n: number | null }>`SELECT points_balance(${customerId}::uuid) AS n`.execute(trx);
  return Math.max(0, rows[0]?.n ?? 0);
}

export const rewardLabel = (r: { kind: string; discountCents: number | null; productName: string | null }) =>
  r.kind === 'product'
    ? `${r.productName ?? 'Produto'} grátis`
    : r.kind === 'free_delivery'
      ? `Entrega grátis${r.discountCents ? ` (até ${brl(r.discountCents)})` : ''}`
      : `${brl(r.discountCents ?? 0)} de desconto`;

/** Prêmios que valem nesta loja, do mais barato ao mais caro. Produto: só o que está à venda nela. */
export async function storeRewards(trx: Trx, storeId: string) {
  const rows = await trx
    .selectFrom('pointsRewards as r')
    .leftJoin('products as p', 'p.id', 'r.productId')
    .leftJoin('categories as c', 'c.id', 'p.categoryId')
    .select(['r.id', 'r.kind', 'r.points', 'r.discountCents', 'r.productId', 'p.name as productName', 'p.imageUrl'])
    .where('r.isActive', '=', true)
    .where((eb) =>
      eb.or([
        eb('r.kind', '<>', 'product'),
        eb.and([
          eb('p.storeId', '=', storeId),
          eb('p.showInCatalog', '=', true),
          eb('p.isAvailable', '=', true),
          eb('p.soldByWeight', '=', false),
          eb('p.openPrice', '=', false),
          eb('c.isActive', '=', true),
          eb('c.kind', '<>', 'pizza'),
        ]),
      ]),
    )
    .orderBy('r.points')
    .orderBy('r.createdAt')
    .execute();
  return rows.map(({ productName, ...r }) => ({ ...r, label: rewardLabel({ ...r, productName }) }));
}

/** O que o cardápio mostra (null = a marca não usa pontos). */
export async function publicPoints(trx: Trx, storeId: string) {
  const p = await activePoints(trx);
  return p && { pointsPerReal: p.pointsPerReal, welcomePoints: p.welcomePoints, validDays: p.validDays, rewards: (await storeRewards(trx, storeId)).map((r) => ({ ...r, imageUrl: r.productId ? photoPath('produto', r.productId, r.imageUrl) : null })) };
}

export interface AppliedReward {
  points: number;
  kind: RewardKind;
  label: string;
  discountCents: number;
}

/**
 * Confere o prêmio escolhido e calcula o desconto. Trava a conta do cliente até o pedido ser gravado:
 * dois pedidos ao mesmo tempo não gastam os mesmos pontos.
 */
export async function applyReward(
  trx: Trx,
  input: {
    rewardId: string;
    storeId: string;
    tenantId: string;
    customerId?: string | null;
    phone?: string | null;
    items: PricedItem[];
    pricing: PricingData;
    subtotalCents: number;
    deliveryFeeCents: number;
    orderType: string;
  },
): Promise<AppliedReward> {
  if (!(await activePoints(trx))) throw refused('O programa de pontos não está mais ativo');
  const reward = (await storeRewards(trx, input.storeId)).find((r) => r.id === input.rewardId);
  if (!reward) throw refused('Este prêmio não está mais disponível');
  const customerId = input.customerId ?? (input.phone ? (await customerByPhone(trx, input.tenantId, input.phone))?.id : null);
  if (!customerId) throw refused('Este cliente ainda não tem pontos');
  await sql`SELECT pg_advisory_xact_lock(hashtext(${`points:${customerId}`}))`.execute(trx);
  const balance = await pointsBalance(trx, customerId);
  if (balance < reward.points) throw refused(`Pontos insuficientes: o prêmio custa ${reward.points} e o saldo é ${balance}`);

  let discountCents = 0;
  if (reward.kind === 'discount') {
    discountCents = reward.discountCents ?? 0;
    if (input.subtotalCents < discountCents) throw refused(`Para usar este prêmio, o pedido precisa ter pelo menos ${brl(discountCents)} em produtos`);
  } else if (reward.kind === 'free_delivery') {
    if (input.orderType !== 'delivery' || !input.deliveryFeeCents) throw refused('A entrega grátis só vale em pedido com taxa de entrega');
    discountCents = Math.min(input.deliveryFeeCents, reward.discountCents ?? input.deliveryFeeCents);
  } else {
    // uma unidade sai de graça; os adicionais dela são cobrados
    const product = input.items.some((i) => i.productId === reward.productId) ? input.pricing.products.get(reward.productId ?? '') : undefined;
    if (!product) throw refused(`Adicione ao pedido o produto do prêmio: ${reward.label.replace(/ grátis$/, '')}`);
    discountCents = product.promoPriceCents ?? product.priceCents;
  }
  if (!discountCents) throw refused('Este prêmio não dá desconto neste pedido');
  return { points: reward.points, kind: reward.kind as RewardKind, label: reward.label.slice(0, 200), discountCents };
}
