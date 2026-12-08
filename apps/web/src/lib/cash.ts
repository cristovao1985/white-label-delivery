import type { OrderChannel } from './orders';

export type MovementKind = 'withdrawal' | 'deposit';
export type MovementCategory = 'courier' | 'supplier' | 'expense' | 'owner' | 'change' | 'other';

export const CATEGORY_LABEL: Record<MovementCategory, string> = {
  courier: 'Entregador',
  supplier: 'Fornecedor',
  expense: 'Despesa da loja',
  owner: 'Retirada do dono',
  change: 'Troco',
  other: 'Outro',
};

/** para que saiu (sangria) ou por que entrou (reforço) */
export const CATEGORIES: Record<MovementKind, MovementCategory[]> = {
  withdrawal: ['courier', 'supplier', 'expense', 'owner', 'other'],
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
}

export interface CurrentCash {
  register: CashRegister | null;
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
