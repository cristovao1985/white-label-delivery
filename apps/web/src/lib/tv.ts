import type { PublicMenu } from '@/lib/catalog';
import { deviceCall } from '@/lib/kitchen';
import { api } from './api';

/** Oxe TV: programação da TV do salão. */

export interface TvSettings {
  /** auto: o sistema escolhe os produtos; chosen: só os da lista; off: só as artes */
  products: 'auto' | 'chosen' | 'off';
  seconds: number;
  showPrice: boolean;
  showQr: boolean;
}

export interface TvSlide {
  id: string;
  /** null = arte enviada pela loja */
  productId: string | null;
  title: string;
  seconds: number | null;
  days: number[];
  fromTime: string | null;
  toTime: string | null;
  isActive: boolean;
}

export interface TvProgram {
  tenant: string;
  store: string;
  storeName: string;
  timezone: string;
  now: string;
  settings: TvSettings;
  slides: TvSlide[];
  menu: PublicMenu;
}

export interface ReadyOrder {
  id: string;
  number: number;
  name: string;
}

/** posição da tela em graus (TV pendurada em pé) */
export const ROTATION_LABEL: Record<number, string> = { 0: 'Deitada', 90: 'Em pé, gira à direita', 270: 'Em pé, gira à esquerda' };

// ------------------------------------------------------------ totem (a TV fala com a API em public/oxe-tv.js)
export const kioskReady = (token: string) => deviceCall<{ ready: ReadyOrder[] }>(token, '/kds/kiosk/ready').then((r) => r.ready);

// ------------------------------------------------------------ painel
const base = (storeId: string) => `/stores/${storeId}/tv`;
export const loadTv = (storeId: string) => api<TvProgram>(base(storeId));
export const tvImage = (storeId: string, id: string) => api<{ image: string }>(`${base(storeId)}/slides/${id}/image`).then((r) => r.image);
export const saveTvSettings = (storeId: string, json: TvSettings) => api<TvSettings>(`${base(storeId)}/settings`, { method: 'PUT', json });
export const addTvSlides = (storeId: string, json: { image: string; title?: string } | { productIds: string[] }) => api<{ ok: true }>(`${base(storeId)}/slides`, { method: 'POST', json });
export const updateTvSlide = (storeId: string, id: string, json: Partial<Omit<TvSlide, 'id' | 'productId'>>) => api<{ ok: true }>(`${base(storeId)}/slides/${id}`, { method: 'PATCH', json });
export const removeTvSlide = (storeId: string, id: string) => api<{ ok: true }>(`${base(storeId)}/slides/${id}`, { method: 'DELETE' });
export const orderTvSlides = (storeId: string, ids: string[]) => api<{ ok: true }>(`${base(storeId)}/order`, { method: 'PUT', json: { ids } });

// ------------------------------------------------------------ o que passa agora

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** dia da semana e hora no relógio da loja (o do aparelho pode estar em outro fuso) */
function storeClock(at: number, timezone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, x.value]),
  );
  return { day: WEEK.indexOf(p.weekday), time: `${p.hour}:${p.minute}` };
}

/** A arte (ou produto) passa agora? Faixa que cruza a meia-noite vale pelo dia em que começou. */
export function onAir(s: TvSlide, at: number, timezone: string) {
  if (!s.isActive) return false;
  const { day, time } = storeClock(at, timezone);
  if (!s.fromTime || !s.toTime) return s.days.includes(day);
  if (s.fromTime < s.toTime) return s.days.includes(day) && time >= s.fromTime && time < s.toTime;
  return time >= s.fromTime ? s.days.includes(day) : time < s.toTime && s.days.includes((day + 6) % 7);
}
