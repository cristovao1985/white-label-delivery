import { api } from './api';

export interface StopAddress {
  street: string;
  number: string;
  complement?: string | null;
  reference?: string | null;
  neighborhood: string;
  city: string;
  zipCode?: string | null;
}

/** gps = enviado pelo cliente no catálogo ("estou no endereço de entrega"), o mais preciso */
export type LocationSource = 'geocoded' | 'approximate' | 'manual' | 'gps' | null;

export interface Point {
  lat: number;
  lng: number;
}

/** Resposta do POST /stores/:id/route-plan */
export interface RoutePlan {
  store: Point;
  stops: {
    orderId: string;
    number: number;
    customerName: string;
    deliveryAddress: StopAddress | null;
    lat: number | null;
    lng: number | null;
    locationSource: LocationSource;
  }[];
  distanceKm: number;
  roundTripKm: number;
  originalRoundTripKm: number;
}

/** Parada nas páginas do entregador (/entrega e /rota). */
export interface PublicStop {
  orderId: string;
  number: number;
  status: 'placed' | 'preparing' | 'dispatch' | 'completed' | 'cancelled';
  customerName: string;
  customerPhone: string | null;
  deliveryAddress: StopAddress | null;
  notes: string | null;
  totalCents: number;
  deliveryFeeCents: number;
  paymentMethod: string | null;
  /** bandeira do vale-refeição */
  paymentBrand?: string | null;
  changeForCents: number | null;
  isPaid: boolean;
  locationSource: LocationSource;
  lat: number | null;
  lng: number | null;
  deliveredAt: string | null;
  /** itens do pedido (sem preços), para o entregador conferir */
  items?: { name: string; quantity: number; soldByWeight?: boolean; notes: string | null; options: { groupName: string; name: string; quantity: number }[] }[];
}

export interface PublicStore {
  name: string;
  phone: string | null;
  street: string;
  number: string;
  neighborhood: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  displayName: string | null;
  logoUrl: string | null;
  primaryColor: string | null;
}

/** "Rua A, 10 - Centro, Arcoverde - PE" (para o mapa achar pelo texto quando não há coordenadas). */
export function addressLine(a: StopAddress, state?: string) {
  return [`${a.street}, ${a.number}`, a.neighborhood, [a.city, state].filter(Boolean).join(' - ')].filter(Boolean).join(', ');
}

type Dest = { point?: Point | null; address?: string };
const target = (d: Dest) => (d.point ? `${d.point.lat},${d.point.lng}` : (d.address ?? ''));

/** Google Maps já em modo rota (navegação) até o destino, saindo de onde o entregador está. */
export const googleMapsUrl = (d: Dest) => `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${encodeURIComponent(target(d))}`;

export const wazeUrl = (d: Dest) =>
  d.point ? `https://waze.com/ul?ll=${d.point.lat},${d.point.lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(d.address ?? '')}&navigate=yes`;

/**
 * Rota inteira no Google Maps: loja → paradas na ordem. O link aceita até 9 paradas
 * intermediárias (no celular o app pode mostrar menos); acima disso, a página mostra cada parada.
 */
export function googleRouteUrl(origin: Point, stops: Dest[]) {
  if (!stops.length) return null;
  const pts = stops.slice(0, 10).map(target);
  const destination = pts[pts.length - 1];
  const waypoints = pts.slice(0, -1);
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${origin.lat},${origin.lng}&destination=${encodeURIComponent(destination)}${waypoints.length ? `&waypoints=${encodeURIComponent(waypoints.join('|'))}` : ''}`;
}

export const stopPoint = (s: { lat: number | null; lng: number | null }): Point | null => (s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng } : null);

export const deliveryPageUrl = (token: string) => `${window.location.origin}/entrega?t=${encodeURIComponent(token)}`;
export const routePageUrl = (token: string) => `${window.location.origin}/rota?t=${encodeURIComponent(token)}`;

export const getDeliveryLink = (orderId: string) => api<{ token: string }>(`/orders/${orderId}/delivery-link`).then((r) => deliveryPageUrl(r.token));
export const getRouteLink = (deliveryId: string) => api<{ token: string }>(`/deliveries/${deliveryId}/link`).then((r) => routePageUrl(r.token));
