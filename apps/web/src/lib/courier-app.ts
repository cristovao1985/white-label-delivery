/**
 * App do entregador (/entregador): conta própria (WhatsApp + PIN), separada do login das lojas.
 */
import { ApiError } from './api';
import { PLATFORM_LOGO_TEXT } from './platform';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const TOKEN_KEY = 'dwl.entregador';

export const COURIER_APP_NAME = `${PLATFORM_LOGO_TEXT.replace(/[!.]+$/, '')} Entregador`;

export const courierAuth = {
  get token() {
    return typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    localStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
  },
};

export async function courierAppApi<T>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  const token = courierAuth.token;
  const res = await fetch(`${API_URL}/courier-app${path}`, {
    method: init.method ?? 'GET',
    headers: {
      ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg = Array.isArray(body.message) ? body.message.join('\n') : body.message;
    if (res.status === 401 && token && !path.startsWith('/login')) courierAuth.clear();
    throw new ApiError(res.status, msg ?? 'Erro inesperado');
  }
  // 204 (sem conteúdo, ex.: ligar avisos): não há o que ler
  return res.status === 204 ? (undefined as T) : res.json();
}

export type LinkStatus = 'pending' | 'active' | 'revoked';

export interface CourierStore {
  tenantId: string;
  name: string;
  logoUrl: string | null;
  color: string | null;
  status: LinkStatus;
  pendingCents: number;
  pendingDeliveries: number;
}

export type VehicleType = 'motorcycle' | 'car' | 'bicycle' | 'on_foot';
export const VEHICLE_LABEL: Record<VehicleType, string> = { motorcycle: 'Moto', car: 'Carro', bicycle: 'Bicicleta', on_foot: 'A pé' };
/** moto e carro têm placa */
export const hasPlate = (v: VehicleType | '') => v === 'motorcycle' || v === 'car';

export interface CourierVehicle {
  type: VehicleType;
  plate: string | null;
  model: string | null;
  color: string | null;
  updatedAt: string | null;
}

/** Placa como o entregador digita: maiúsculas, sem traço, até 7. */
export const cleanPlate = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
/** Placa válida: antiga (ABC1234) ou Mercosul (ABC1D23). */
export const validPlate = (s: string) => /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(s);
/** Placa antiga com traço (ABC-1234); Mercosul fica junta (ABC1D23). */
export const formatPlate = (s: string) => (/^[A-Z]{3}[0-9]{4}$/.test(s) ? `${s.slice(0, 3)}-${s.slice(3)}` : s);

/** "Moto · CG 160 · Vermelha · ABC1D23" */
export function vehicleText(v: CourierVehicle | null) {
  if (!v) return 'Veículo não informado';
  return [VEHICLE_LABEL[v.type], v.model, v.color, v.plate ? formatPlate(v.plate) : null].filter(Boolean).join(' · ');
}

export interface CourierMe {
  account: { name: string; phone: string; vehicle: CourierVehicle | null };
  stores: CourierStore[];
  totalPendingCents: number;
}

export interface Statement {
  status: 'active' | 'revoked';
  from: string;
  to: string;
  payType: 'fixed_per_delivery' | 'percent_of_fee' | 'daily' | null;
  payValue: number | null;
  pendingAllCents: number;
  period: {
    deliveries: number;
    paidDeliveries: number;
    pending: { deliveries: number; feesCents: number; days: string[]; dailyCents: number; totalCents: number };
  };
  lines: { orderId: string; number: number; storeName: string; neighborhood: string | null; day: string; deliveredAt: string; feeCents: number; paid: boolean }[];
  payments: {
    id: string;
    periodStart: string;
    periodEnd: string;
    deliveries: number;
    deliveryFeesCents: number;
    dailyCents: number;
    adjustmentCents: number;
    tabDiscountCents?: number;
    totalCents: number;
    notes: string | null;
    paidAt: string;
  }[];
}

/** Chamada da loja no app do entregador. */
export interface WorkCall {
  id: string;
  storeId: string;
  storeName: string;
  status: 'ringing' | 'accepted';
  expiresAt: string;
  /** contado pelo servidor; a tela converte para o relógio do aparelho */
  secondsLeft: number;
  orders: number;
  neighborhoods: string[];
  feeCents: number | null;
}

/** Situação do entregador em cada negócio: fila, rota e chamada aberta. */
export interface CourierWork {
  tenantId: string;
  stores: { id: string; name: string }[];
  queue: { storeId: string; storeName: string; arrivedAt: string; position: number } | null;
  onRoute: boolean;
  call: WorkCall | null;
}

/** Link que o QR da loja abre (o celular já cai no app com o código preenchido). */
export const courierJoinUrl = (code: string) => `${window.location.origin}/entregador?codigo=${encodeURIComponent(code)}`;

/** Letras do código como o entregador digita (maiúsculas, sem espaço). */
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
