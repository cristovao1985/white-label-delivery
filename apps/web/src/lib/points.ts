import { formatBRL } from './api';

export type RewardKind = 'discount' | 'product' | 'free_delivery';

/** Prêmio que o cliente pode trocar nesta loja. */
export interface PointsReward {
  id: string;
  kind: RewardKind;
  points: number;
  /** desconto: o valor; entrega grátis: até quanto a loja cobre */
  discountCents: number | null;
  productId: string | null;
  imageUrl?: string | null;
  label: string;
}

/** Regras que o cardápio mostra. */
export interface PointsRules {
  pointsPerReal: number;
  welcomePoints: number;
  validDays: number | null;
  rewards: PointsReward[];
}

export const pts = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'ponto' : 'pontos'}`;

/** produto que é prêmio → quantos pontos custa (o mais barato) */
export function rewardPointsByProduct(rules: PointsRules | null | undefined) {
  const m = new Map<string, number>();
  for (const r of rules?.rewards ?? []) if (r.productId && r.points < (m.get(r.productId) ?? Infinity)) m.set(r.productId, r.points);
  return m;
}

/** Quanto o prêmio desconta neste pedido, ou o motivo de ainda não dar para usar. A API confere de novo. */
export function rewardValue(
  r: PointsReward,
  o: { subtotalCents: number; feeCents: number; delivery: boolean; /** preço do produto do prêmio, se ele está no pedido */ productPriceCents: number | null },
): { cents: number; problem?: string } {
  if (r.kind === 'discount') {
    const cents = r.discountCents ?? 0;
    return o.subtotalCents < cents ? { cents: 0, problem: `Para pedidos a partir de ${formatBRL(cents)}` } : { cents };
  }
  if (r.kind === 'free_delivery') {
    if (!o.delivery) return { cents: 0, problem: 'Só em pedido para entrega' };
    if (!o.feeCents) return { cents: 0, problem: 'A entrega deste pedido já é grátis' };
    return { cents: Math.min(o.feeCents, r.discountCents ?? o.feeCents) };
  }
  return o.productPriceCents == null ? { cents: 0, problem: 'Adicione o produto ao pedido' } : { cents: o.productPriceCents };
}

// ------------------------------------------------------------------ painel

export interface PointsProgram {
  isActive: boolean;
  pointsPerReal: number;
  welcomePoints: number;
  validDays: number | null;
  countStoreOrders: boolean;
  startsAt: string;
}
export interface PanelReward extends PointsReward {
  isActive: boolean;
  productName: string | null;
  storeName: string | null;
  /** produto em falta ou fora do cardápio: o cliente não vê o prêmio */
  hidden: boolean;
}
export interface PointsData {
  program: PointsProgram | null;
  rewards: PanelReward[];
}
export interface PointsOverview {
  given: number;
  redeemed: number;
  redemptions: number;
  discountCents: number;
  top: { label: string | null; count: number; discountCents: number }[];
  customers: { id: string; name: string; phone: string | null; balance: number }[];
}
export interface CustomerPoints {
  isActive: boolean;
  balance: number;
  entries: {
    id: string;
    kind: 'earn' | 'welcome' | 'redeem' | 'adjust' | 'expire';
    points: number;
    reason: string | null;
    createdAt: string;
    orderNumber: number | null;
    createdByName: string | null;
  }[];
}
