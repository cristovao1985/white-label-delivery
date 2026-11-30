import { formatBRL } from './api';

export type Vehicle = 'motorcycle' | 'bicycle' | 'car' | 'on_foot';
export type PayType = 'fixed_per_delivery' | 'percent_of_fee' | 'daily';

export interface Courier {
  id: string;
  name: string;
  phone: string;
  document: string | null;
  vehicle: Vehicle;
  vehiclePlate: string | null;
  payType: PayType;
  payValue: number;
  isActive: boolean;
  storeIds: string[];
}

export interface RouteStop {
  orderId: string;
  number: number;
  customerName: string;
  deliveryAddress: { street: string; number: string; neighborhood: string } | null;
  totalCents: number;
  paymentMethod: string | null;
  changeForCents: number | null;
  isPaid: boolean;
  deliveredAt: string | null;
  stopSequence: number;
}

export interface Route {
  deliveryId: string;
  departedAt: string;
  orders: RouteStop[];
}

export interface CourierNow {
  id: string;
  name: string;
  phone: string;
  vehicle: Vehicle;
  payType: PayType;
  status: 'available' | 'on_route';
  routes: Route[];
  today: { deliveries: number; feeCents: number };
}

export interface CouriersNow {
  couriers: CourierNow[];
  unassignedRoutes: Route[];
}

export interface ReportLine {
  orderId: string;
  number: number;
  storeName: string;
  customerName: string;
  deliveryAddress: { neighborhood: string } | null;
  deliveryFeeCents: number;
  totalCents: number;
  departedAt: string;
  deliveredAt: string;
  courierFeeCents: number;
  day: string;
  paid: boolean;
}

export interface CourierPayment {
  id: string;
  courierId: string;
  courierName: string;
  periodStart: string;
  periodEnd: string;
  deliveries: number;
  deliveryFeesCents: number;
  dailyCents: number;
  adjustmentCents: number;
  totalCents: number;
  notes: string | null;
  paidAt: string;
  paidByName: string | null;
}

export interface CourierReport {
  from: string;
  to: string;
  totals: { deliveries: number; customerFeesCents: number; pendingCents: number; paidCents: number };
  couriers: {
    courierId: string | null;
    courierName: string;
    payType: PayType | null;
    payValue: number | null;
    deliveries: number;
    daysWorked: number;
    customerFeesCents: number;
    pending: { deliveries: number; feesCents: number; days: string[]; dailyCents: number; totalCents: number };
    paid: { deliveries: number };
    lines: ReportLine[];
  }[];
  payments: CourierPayment[];
}

export const VEHICLE_LABEL: Record<Vehicle, string> = {
  motorcycle: 'Moto',
  bicycle: 'Bicicleta',
  car: 'Carro',
  on_foot: 'A pé',
};

export const PAY_LABEL: Record<PayType, string> = {
  fixed_per_delivery: 'Valor fixo por entrega',
  percent_of_fee: '% da taxa de entrega',
  daily: 'Diária',
};

/** "R$ 6,00 por entrega", "80% da taxa", "R$ 80,00 por dia" */
export function describePay(payType: PayType | null, payValue: number | null) {
  if (!payType || payValue == null) return '—';
  if (payType === 'fixed_per_delivery') return `${formatBRL(payValue)} por entrega`;
  if (payType === 'percent_of_fee') return `${(payValue / 100).toLocaleString('pt-BR')}% da taxa`;
  return `${formatBRL(payValue)} por dia`;
}
