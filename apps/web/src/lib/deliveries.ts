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
  /** só para quem cuida de algumas lojas: também atende lojas que essa pessoa não vê */
  otherStores?: boolean;
}

export interface RouteStop {
  orderId: string;
  number: number;
  customerName: string;
  deliveryAddress: { street: string; number: string; neighborhood: string } | null;
  totalCents: number;
  paymentMethod: string | null;
  /** bandeira do vale-refeição */
  paymentBrand?: string | null;
  changeForCents: number | null;
  isPaid: boolean;
  deliveredAt: string | null;
  stopSequence: number;
  /** ponto da entrega no mapa (null = endereço não localizado) */
  lat?: number | null;
  lng?: number | null;
}

export interface Route {
  deliveryId: string;
  /** já saiu? (entregador/loja marcou, entregou alguma parada ou passou o tempo da saída automática) */
  started: boolean;
  /** despachada (ainda aguardando saída) */
  assignedAt: string;
  /** saída (null enquanto aguarda) */
  departedAt: string | null;
  /** última posição enviada pela página da rota (a cada 2 min); null = o entregador não está compartilhando */
  position?: { lat: number; lng: number; accuracyM: number | null; seenAt: string } | null;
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
  store?: { name: string; lat: number | null; lng: number | null };
}

/** posição com mais de 5 min: o celular provavelmente bloqueou a tela ou saiu da página */
export const POSITION_STALE_MIN = 5;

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
  /** fiado do entregador descontado do pagamento */
  tabDiscountCents: number;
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
    /** fiado em aberto do entregador */
    tabOpenCents: number;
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

/** Regra mostrada na tela. "full_fee" = % da taxa com 100% (o entregador fica com a taxa toda). */
export type PayRule = 'full_fee' | PayType;
export const FULL_FEE = 10_000; // 100% (percentual guardado ×100)

export const PAY_LABEL: Record<PayRule, string> = {
  full_fee: 'Fica com a taxa de entrega (100%)',
  fixed_per_delivery: 'Valor fixo por entrega',
  percent_of_fee: 'Parte da taxa de entrega (%)',
  daily: 'Diária',
};

export const ruleOf = (payType: PayType, payValue: number): PayRule =>
  payType === 'percent_of_fee' && payValue === FULL_FEE ? 'full_fee' : payType;

/** "R$ 6,00 por entrega", "80% da taxa", "R$ 80,00 por dia" */
export function describePay(payType: PayType | null, payValue: number | null) {
  if (!payType || payValue == null) return '—';
  if (payType === 'fixed_per_delivery') return `${formatBRL(payValue)} por entrega`;
  if (payType === 'percent_of_fee') return payValue === FULL_FEE ? 'fica com a taxa de entrega' : `${(payValue / 100).toLocaleString('pt-BR')}% da taxa`;
  return `${formatBRL(payValue)} por dia`;
}
