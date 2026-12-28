import type { OrderDetail } from './orders';

export type CustomerKind = 'customer' | 'employee' | 'courier';
export const KIND_LABEL: Record<CustomerKind, string> = { customer: 'Cliente', employee: 'Funcionário', courier: 'Entregador' };

export type TabMethod = 'cash' | 'pix' | 'credit_card' | 'debit_card' | 'payroll' | 'courier' | 'other';
export const TAB_METHOD_LABEL: Record<TabMethod, string> = {
  cash: 'Dinheiro',
  pix: 'Pix',
  credit_card: 'Cartão de crédito',
  debit_card: 'Cartão de débito',
  payroll: 'Desconto no salário',
  courier: 'Desconto nas entregas',
  other: 'Outro',
};
/** entra dinheiro na loja (desconto no salário e nas entregas só quita a conta) */
export const TAB_MONEY: TabMethod[] = ['cash', 'pix', 'credit_card', 'debit_card', 'other'];

/** Item em aberto na conta: pedido no fiado ou lançamento direto (dívida antiga, cobrança, vale). */
export interface TabOrder {
  type: 'order' | 'charge';
  id: string;
  /** só pedido */
  number: number | null;
  /** só lançamento */
  kind: 'debt' | 'advance' | null;
  description: string | null;
  placedAt: string;
  totalCents: number;
  openCents: number;
  customerId: string;
}
export interface TabPayment {
  id: string;
  customerId: string;
  name: string;
  amountCents: number;
  method: TabMethod;
  notes: string | null;
  createdAt: string;
  createdByName: string | null;
  /** descontado no acerto do entregador: estorna por lá */
  fromCourier: boolean;
  registerClosed: boolean;
  orders: { number: number; cents: number }[] | null;
  charges: { kind: string; description: string | null; cents: number }[] | null;
}

export const chargeLabel = (c: { kind: string | null; description: string | null }) =>
  c.kind === 'advance' ? `Vale${c.description ? `: ${c.description}` : ''}` : (c.description ?? 'Dívida anterior');
export interface TabPerson {
  customerId: string;
  name: string;
  phone: string | null;
  kind: CustomerKind;
  tabLimitCents: number | null;
  orders: number;
  /** lançamentos sem pedido */
  charges: number;
  openCents: number;
  since: string;
}

export interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  kind: CustomerKind;
  courierId: string | null;
  tabLimitCents: number | null;
  notes: string | null;
  createdAt: string;
  lastOrderAt: string | null;
  orders: number;
  spentCents: number;
  openCents: number;
}
export interface CustomerList {
  count: number;
  owing: number;
  openCents: number;
  customers: CustomerRow[];
}
export interface CustomerAccount extends Omit<CustomerRow, 'lastOrderAt' | 'orders' | 'spentCents' | 'openCents'> {
  courierName: string | null;
  stats: { orders: number; cancelled: number; spentCents: number; firstOrderAt: string | null; lastOrderAt: string | null };
  orders: (Pick<OrderDetail, 'id' | 'number' | 'placedAt' | 'status' | 'channel' | 'type' | 'tableLabel' | 'paymentMethod' | 'paymentParts' | 'isPaid' | 'totalCents'> & { tabPaidCents: number })[];
  addresses: Record<string, string | null>[];
  tab: { openCents: number; orders: TabOrder[]; payments: TabPayment[] };
}

/** pessoa achada pelo nome (Novo pedido, Receber pagamento) */
export interface CustomerMatch {
  id: string | null;
  courierId: string | null;
  kind: CustomerKind;
  phone: string | null;
  openCents: number;
  name: string;
  ordersCount: number;
  lastOrderAt: string | null;
}
