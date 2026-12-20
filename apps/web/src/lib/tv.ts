import { slideItems } from '@/components/kiosk/welcome-slides';
import type { MenuItem } from '@/components/catalog/menu-highlights';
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

// ------------------------------------------------------------ TV e totem
export const tvProgram = (token: string) => deviceCall<TvProgram>(token, '/kds/tv');
export const tvState = (token: string) => deviceCall<{ rotation: number; ready: ReadyOrder[]; version: string }>(token, '/kds/tv/state');
export const tvMedia = (token: string, id: string) => deviceCall<{ image: string }>(token, `/kds/tv/media/${id}`).then((r) => r.image);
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

export type TvItem = { key: string; seconds: number } & ({ media: string; product?: undefined } | { product: MenuItem; media?: undefined });

/** Sequência que passa na TV neste momento. */
export function playlist(p: TvProgram, at: number): TvItem[] {
  const { settings, menu } = p;
  const live = p.slides.filter((s) => onAir(s, at, p.timezone));
  const media = (s: TvSlide): TvItem => ({ key: s.id, seconds: s.seconds ?? settings.seconds, media: s.id });
  if (settings.products === 'chosen') {
    const byId = new Map(menu.categories.flatMap((c) => c.products.map((x) => [x.id, { p: x, c }] as const)));
    return live.flatMap((s): TvItem[] => {
      if (!s.productId) return [media(s)];
      const item = byId.get(s.productId);
      // em falta ou fora do cardápio: pula, e volta sozinho quando a loja repuser
      return item?.p.isAvailable ? [{ key: s.id, seconds: s.seconds ?? settings.seconds, product: item }] : [];
    });
  }
  const arts = live.filter((s) => !s.productId).map(media);
  if (settings.products === 'off') return arts;
  // automático: uma arte a cada dois produtos, sem deixar nenhuma de fora
  const out: TvItem[] = [];
  let a = 0;
  slideItems(menu).forEach((i, n) => {
    out.push({ key: i.p.id, seconds: settings.seconds, product: i });
    if (n % 2 && arts.length) {
      const art = arts[a++ % arts.length];
      out.push({ ...art, key: `${art.key}:${n}` });
    }
  });
  return [...out, ...arts.slice(a)];
}
