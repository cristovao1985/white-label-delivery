export interface Waiter {
  /** é quem está usando (mesmo WhatsApp do login) */
  isMe?: boolean;
  id: string;
  name: string;
  phone: string | null;
  commissionPercent: number;
  isActive: boolean;
}

export type WaiterPayMode = 'service_fee' | 'commission';

export interface WaiterPayment {
  id: string;
  waiterId: string;
  waiterName: string;
  periodStart: string;
  periodEnd: string;
  payMode: WaiterPayMode;
  orders: number;
  salesCents: number;
  amountCents: number;
  adjustmentCents: number;
  totalCents: number;
  fromCash: boolean;
  notes: string | null;
  paidAt: string;
  paidByName: string | null;
}

export interface WaiterReport {
  from: string;
  to: string;
  payMode: WaiterPayMode;
  serviceFeePercent: number | null;
  waiters: {
    waiterId: string;
    name: string;
    isActive: boolean;
    commissionPercent: number;
    orders: number;
    salesCents: number;
    serviceFeeCents: number;
    pending: { orders: number; salesCents: number; serviceFeeCents: number; amountCents: number };
  }[];
  totals: { orders: number; salesCents: number; serviceFeeCents: number; pendingCents: number; paidCents: number };
  payments: WaiterPayment[];
}

export const pct = (n: number) => `${String(n).replace('.', ',')}%`;
