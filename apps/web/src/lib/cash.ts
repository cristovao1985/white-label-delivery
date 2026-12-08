import type { OrderChannel } from './orders';

export type MovementKind = 'withdrawal' | 'deposit';
export type MovementCategory = 'courier' | 'waiter' | 'supplier' | 'expense' | 'owner' | 'change' | 'tab' | 'other';

export const CATEGORY_LABEL: Record<MovementCategory, string> = {
  courier: 'Entregador',
  waiter: 'Garçom',
  supplier: 'Fornecedor',
  expense: 'Despesa da loja',
  owner: 'Retirada do dono',
  change: 'Troco',
  tab: 'Fiado recebido',
  other: 'Outro',
};

/** para que saiu (sangria) ou por que entrou (reforço) */
export const CATEGORIES: Record<MovementKind, MovementCategory[]> = {
  withdrawal: ['courier', 'waiter', 'supplier', 'expense', 'owner', 'other'],
  deposit: ['change', 'other'],
};

type Line = { orders: number; totalCents: number };

export interface CashSummary {
  orders: number;
  salesCents: number;
  byPayment: (Line & { paymentMethod: string | null })[];
  byChannel: (Line & { channel: OrderChannel })[];
  unpaid: Line;
  cancelled: Line;
  inProgress: number;
  cashSalesCents: number;
  withdrawalsCents: number;
  depositsCents: number;
  openingCents: number;
  expectedCashCents: number;
  /** taxa de serviço cobrada (já está dentro das vendas) */
  serviceFeeCents?: number;
  /** composição do faturamento (caixas antigos não têm) */
  itemsCents?: number;
  deliveryFeeCents?: number;
  /** taxas extras lançadas nos pedidos */
  extraFeeCents?: number;
  discountCents?: number;
  /** vendas em dinheiro ainda não pagas */
  cashUnpaidCents?: number;
  /** pedidos do dia feitos antes de abrir o caixa (já incluídos) */
  earlyOrders?: number;
}

export interface CashRegister {
  id: string;
  openedAt: string;
  openingCents: number;
  openingNotes: string | null;
  closedAt: string | null;
  countedCashCents: number | null;
  expectedCashCents: number | null;
  closingNotes: string | null;
  openedByName: string | null;
  closedByName: string | null;
}

export interface CashMovement {
  id: string;
  kind: MovementKind;
  category: MovementCategory;
  amountCents: number;
  description: string | null;
  createdAt: string;
  createdByName: string | null;
  courierName: string | null;
  waiterName?: string | null;
}

export interface CurrentCash {
  register: CashRegister | null;
  /** sem caixa aberto: a loja já usou o caixa alguma vez */
  usesCash?: boolean;
  movements?: CashMovement[];
  /** só para gerente e dono */
  summary?: CashSummary;
}

export interface CashList {
  from: string;
  to: string;
  registers: (CashRegister & { summary: CashSummary; differenceCents: number | null })[];
  totals: {
    registers: number;
    orders: number;
    salesCents: number;
    withdrawalsCents: number;
    depositsCents: number;
    unpaidCents?: number;
    cancelledCents?: number;
    byPayment: (Line & { paymentMethod: string | null })[];
    byChannel: (Line & { channel: OrderChannel })[];
  };
}

export interface CashDetail {
  register: CashRegister;
  summary: CashSummary;
  movements: CashMovement[];
  differenceCents: number | null;
}

/** "08/12 às 18:05" */
export const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ');

/** Sangrias e reforços somados por categoria. */
export function movementsByCategory(list: CashMovement[]) {
  const map = new Map<string, { kind: MovementKind; category: MovementCategory; count: number; cents: number }>();
  for (const m of list) {
    const k = m.kind + m.category;
    const cur = map.get(k) ?? { kind: m.kind, category: m.category, count: 0, cents: 0 };
    cur.count++;
    cur.cents += m.amountCents;
    map.set(k, cur);
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents);
}

/**
 * Onde está o dinheiro do caixa: a gaveta (dinheiro) e cada forma de pagamento que não passa por ela.
 * A soma é o total do caixa: fundo de troco + faturamento + reforços − sangrias.
 */
export function moneyParts(s: CashSummary) {
  const parts = [
    { key: 'drawer', paymentMethod: 'cash' as string | null, label: 'Na gaveta (dinheiro)', orders: 0, cents: s.expectedCashCents },
    ...s.byPayment
      .filter((p) => p.paymentMethod !== 'cash')
      .map((p) => ({ key: p.paymentMethod ?? 'none', paymentMethod: p.paymentMethod, label: '', orders: p.orders, cents: p.totalCents })),
  ];
  return { totalCents: s.openingCents + s.salesCents + s.depositsCents - s.withdrawalsCents, parts };
}

/** como aparece cada forma de pagamento no "Onde está o dinheiro" */
export const WHERE_LABEL: Record<string, string> = {
  pix: 'Pix (na conta)',
  credit_card: 'Cartão de crédito (maquininha)',
  debit_card: 'Cartão de débito (maquininha)',
  voucher: 'Vale-refeição',
  marketplace: 'Pago no app (repasse da plataforma)',
  online: 'Pago online',
  tab: 'Fiado (a receber)',
  none: 'Sem forma de pagamento',
};
