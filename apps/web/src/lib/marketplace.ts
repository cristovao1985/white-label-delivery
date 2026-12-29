import { storePath, tenantPath } from './catalog-path';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const CITY_KEY = 'dwl.marketplace.city';

export interface MarketplaceCity {
  city: string;
  state: string;
  stores: number;
}

export interface MarketplaceStore {
  storeId: string;
  tenantSlug: string;
  storeSlug: string;
  storeName: string;
  brandName: string;
  logoUrl: string | null;
  coverUrl: string | null;
  primaryColor: string;
  neighborhood: string;
  city: string;
  state: string;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  acceptsDineIn: boolean;
  deliveryTimeMin: number;
  deliveryTimeMax: number;
  pickupTimeMin: number;
  pickupTimeMax: number;
  minOrderCents: number;
  isPaused: boolean;
  isOpenNow: boolean;
  /** fechada: quando abre (null = aberta, pausada ou sem horário) */
  nextOpen?: { inDays: number; weekday: number; time: string } | null;
  minFeeCents: number | null;
  nameMatch: boolean;
  /** cliente com uma loja só: o link dispensa o nome da unidade */
  onlyStore?: boolean;
  products: { id: string; name: string; description: string | null; imageUrl: string | null; priceCents: number; fromPrice: boolean }[];
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  if (!res.ok) throw new Error('Não foi possível carregar. Tente de novo.');
  return res.json();
}

export const fetchCities = () => get<MarketplaceCity[]>('/public/marketplace/cities');

export const fetchStores = (c: { city: string; state: string }, q?: string) =>
  get<MarketplaceStore[]>(
    `/public/marketplace/stores?${new URLSearchParams({ city: c.city, state: c.state, ...(q?.trim() ? { q: q.trim() } : {}) })}`,
  );

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/** Loja fechada: "Abre 18:00", "Abre amanhã 11:00", "Abre quinta 11:00". */
export function opensText(s: Pick<MarketplaceStore, 'isPaused' | 'nextOpen'>) {
  if (s.isPaused) return 'Pausada';
  if (!s.nextOpen) return 'Fechada';
  const { inDays, weekday, time } = s.nextOpen;
  return `Abre ${inDays === 0 ? '' : inDays === 1 ? 'amanhã ' : `${WEEKDAYS[weekday]} `}${time}`;
}

/** Link do cardápio da loja (funciona no domínio da plataforma). */
export const storeHref = (s: Pick<MarketplaceStore, 'tenantSlug' | 'storeSlug' | 'onlyStore'>) => storePath(tenantPath(s.tenantSlug), s.storeSlug, s.onlyStore);

/** Cidade escolhida fica salva no navegador. */
export const savedCity = {
  get(): { city: string; state: string } | null {
    if (typeof window === 'undefined') return null;
    try {
      return JSON.parse(localStorage.getItem(CITY_KEY) ?? 'null');
    } catch {
      return null;
    }
  },
  set(c: { city: string; state: string }) {
    localStorage.setItem(CITY_KEY, JSON.stringify({ city: c.city, state: c.state }));
  },
};
