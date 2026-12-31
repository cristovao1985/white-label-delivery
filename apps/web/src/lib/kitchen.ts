'use client';

import type { PublicMenu } from '@/lib/catalog';
import { api } from './api';
import type { OrderChannel, OrderStatus } from './orders';

/** Telas da cozinha (monitor de preparo). "none" vale só na categoria: o item não passa pela cozinha. */
export type KitchenStation = 'kitchen' | 'kitchen2' | 'grill' | 'bar';
export type CategoryStation = KitchenStation | 'none';

export const STATION_LABEL: Record<CategoryStation, string> = {
  kitchen: 'Cozinha',
  kitchen2: 'Cozinha 2',
  grill: 'Churrasqueira',
  bar: 'Bar / Balcão',
  none: 'Não passa pela cozinha',
};
export const STATIONS: KitchenStation[] = ['kitchen', 'kitchen2', 'grill', 'bar'];

export interface KitchenItem {
  id: string;
  name: string;
  quantity: number;
  soldByWeight: boolean;
  notes: string | null;
  station: CategoryStation;
  options: { groupName: string; name: string; quantity: number }[] | null;
}

export interface KitchenOrder {
  id: string;
  number: number;
  status: OrderStatus;
  channel: OrderChannel;
  externalDisplayId: string | null;
  type: 'delivery' | 'pickup' | 'dine_in';
  customerName: string;
  tableLabel: string | null;
  notes: string | null;
  placedAt: string;
  preparingAt: string | null;
  scheduledFor: string | null;
  kitchenDone: Partial<Record<KitchenStation, string>>;
  kitchenReadyAt: string | null;
  waiterName: string | null;
  /** itens somados depois de a primeira parte ficar pronta: o relógio conta daqui */
  kitchenSince?: string | null;
  /** a comanda já teve itens preparados; a lista traz só o que falta */
  hasAdded?: boolean;
  items: KitchenItem[];
}

export const loadKitchen = (storeId: string) => api<KitchenOrder[]>(`/stores/${storeId}/kitchen`);

export const markKitchen = (orderId: string, station: KitchenStation | 'all', done: boolean) =>
  api<{ ok: true; ready: boolean }>(`/orders/${orderId}/kitchen`, { method: 'PUT', json: { station, done } });

/** Itens desta tela ("all" = todas as telas). */
export const itemsFor = (o: KitchenOrder, station: KitchenStation | 'all') =>
  o.items.filter((i) => i.station !== 'none' && (station === 'all' || i.station === station));

/** A parte desta tela já está pronta? ("all": o pedido inteiro) */
export const doneFor = (o: KitchenOrder, station: KitchenStation | 'all') => (station === 'all' ? !!o.kitchenReadyAt : !!o.kitchenDone?.[station]);

// ---------------------------------------------------------------- aparelho conectado por código

/** O que o aparelho mostra: as telas e "Tudo". */
export type DeviceStation = KitchenStation | 'all';
export const DEVICE_STATION_LABEL: Record<DeviceStation, string> = { all: 'Tudo (todas as telas)', kitchen: 'Cozinha', kitchen2: 'Cozinha 2', grill: 'Churrasqueira', bar: 'Bar / Balcão' };

/** acesso do aparelho, guardado só nele */
export const DEVICE_KEY = 'dwl.kds.device';
/** acesso do totem, guardado só nele */
export const KIOSK_KEY = 'dwl.totem.device';

/** acesso da Oxe TV, guardado só nela */
export const TV_KEY = 'dwl.tv.device';

export type DeviceKind = 'kitchen' | 'totem' | 'tv';
export const DEVICE_KIND_LABEL: Record<DeviceKind, string> = { kitchen: 'Monitor da cozinha', totem: 'Totem de autoatendimento', tv: 'Oxe TV (salão)' };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export class DeviceUnauthorized extends Error {}
/** recurso bloqueado pela plataforma: a tela continua conectada, mas não abre até liberar de novo */
export class DeviceBlocked extends Error {}

export async function deviceCall<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { Authorization: `Device ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (res.status === 401) throw new DeviceUnauthorized('Aparelho desconectado');
  const body = await res.json().catch(() => null);
  if (res.status === 403) throw new DeviceBlocked(body?.message ?? 'Recurso não liberado para esta loja');
  if (!res.ok) throw new Error((Array.isArray(body?.message) ? body.message[0] : body?.message) ?? 'Não foi possível falar com o servidor');
  return body as T;
}

export interface DeviceInfo {
  id: string;
  name: string;
  station: DeviceStation;
  storeId: string;
  storeName: string;
  alertSound: string;
}

export const deviceOrders = (token: string) => deviceCall<{ device: DeviceInfo; orders: KitchenOrder[] }>(token, '/kds/orders');
export const deviceMark = (token: string, orderId: string, done: boolean) =>
  deviceCall<{ ok: true; ready: boolean }>(token, `/kds/orders/${orderId}`, { method: 'PUT', body: JSON.stringify({ done }) });

export async function startPairing() {
  const res = await fetch(`${API_URL}/kds/pair`, { method: 'POST' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message ?? 'Não foi possível gerar o código');
  return body as { id: string; code: string; pollToken: string; expiresAt: string };
}

export async function pairingStatus(id: string, pollToken: string) {
  const res = await fetch(`${API_URL}/kds/pair/${id}`, { headers: { 'X-Poll-Token': pollToken } });
  if (res.status === 404) return { status: 'expired' as const };
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message ?? 'Sem conexão');
  return body as { status: 'pending' | 'approved' | 'expired' | 'used'; token?: string; kind?: DeviceKind };
}

// ---------------------------------------------------------------- painel: aparelhos da loja

export interface KitchenDeviceRow {
  id: string;
  name: string;
  station: DeviceStation;
  kind: DeviceKind;
  /** TV em pé: graus para girar a imagem */
  rotation: number;
  /** TV e totem: mostra os pedidos prontos */
  showReady: boolean;
  createdAt: string;
  lastSeenAt: string | null;
}

export const listDevices = (storeId: string) => api<KitchenDeviceRow[]>(`/stores/${storeId}/kitchen-devices`);
export const approveDevice = (storeId: string, body: { code: string; name: string; station?: DeviceStation; kind?: DeviceKind; rotation?: number }) =>
  api<KitchenDeviceRow>(`/stores/${storeId}/kitchen-devices`, { method: 'POST', json: body, notify: false });
export const updateDevice = (id: string, body: { name?: string; station?: DeviceStation; rotation?: number; showReady?: boolean }) =>
  api<KitchenDeviceRow>(`/kitchen-devices/${id}`, { method: 'PATCH', json: body });
export const revokeDevice = (id: string) => api<{ ok: true }>(`/kitchen-devices/${id}`, { method: 'DELETE' });

// ---------------------------------------------------------------- totem

export interface KioskInfo {
  id: string;
  name: string;
  tenant: string;
  store: string;
  storeName: string;
}

export const kioskMenu = (token: string) => deviceCall<{ device: KioskInfo; menu: PublicMenu }>(token, '/kds/kiosk');

export interface KioskOrderBody {
  type: 'pickup' | 'dine_in';
  customer: { name: string; phone?: string };
  items: { productId?: string; pizza?: { categoryId: string; sizeId: string; flavorIds: string[] }; quantity: number; notes?: string; options: { optionId: string; quantity: number }[] }[];
  expectedTotalCents?: number;
}

export const kioskOrder = (token: string, body: KioskOrderBody) =>
  deviceCall<{ id: string; number: number; totalCents: number }>(token, '/kds/kiosk/orders', { method: 'POST', body: JSON.stringify(body) });
