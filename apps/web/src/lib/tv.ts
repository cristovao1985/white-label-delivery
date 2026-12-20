import type { PublicMenu } from '@/lib/catalog';
import { deviceCall } from '@/lib/kitchen';
import { api, ApiError } from './api';

/** Oxe TV: programação da TV do salão. */

export interface TvSettings {
  /** auto: o sistema escolhe os produtos; chosen: só os da lista; off: só as artes */
  products: 'auto' | 'chosen' | 'off';
  seconds: number;
  showPrice: boolean;
  showQr: boolean;
  videoSound: boolean;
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
  /** vídeo da loja (um só): endereço do arquivo */
  video: string | null;
  videoBytes: number | null;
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
  /** o servidor de vídeos está configurado na plataforma */
  videoEnabled: boolean;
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
export const updateTvSlide = (storeId: string, id: string, json: Partial<Omit<TvSlide, 'id' | 'productId' | 'video' | 'videoBytes'>>) => api<{ ok: true }>(`${base(storeId)}/slides/${id}`, { method: 'PATCH', json });
export const removeTvSlide = (storeId: string, id: string) => api<{ ok: true }>(`${base(storeId)}/slides/${id}`, { method: 'DELETE' });
export const orderTvSlides = (storeId: string, ids: string[]) => api<{ ok: true }>(`${base(storeId)}/order`, { method: 'PUT', json: { ids } });

export const MAX_VIDEO_MB = 200;
export const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB`;

/** Envia o vídeo em pedaços (com nova tentativa em cada um) e troca o antigo pelo novo no fim. */
export async function sendTvVideo(storeId: string, file: File, onProgress: (percent: number) => void) {
  if (!/\.mp4$/i.test(file.name) && file.type !== 'video/mp4') throw new Error('Envie um vídeo MP4. Outros formatos não tocam na maioria das TVs');
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`O vídeo tem ${megabytes(file.size)}. O máximo é ${MAX_VIDEO_MB} MB`);
  const url = `${base(storeId)}/video`;
  const { id, chunk } = await api<{ id: string; chunk: number }>(url, { method: 'POST', json: { size: file.size, name: file.name }, notify: false, ownError: true });
  let sent = 0;
  let tries = 0;
  while (sent < file.size) {
    onProgress(Math.floor((sent / file.size) * 100));
    try {
      const r = await api<{ received: number }>(`${url}/${id}?offset=${sent}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file.slice(sent, sent + chunk),
        notify: false,
        ownError: true,
      });
      tries = r.received > sent ? 0 : tries + 1;
      sent = r.received;
      if (tries > 4) throw new Error('O envio parou. Tente de novo');
    } catch (e) {
      // envio perdido no servidor ou sem permissão: não adianta insistir
      if ((e instanceof ApiError && e.status !== 400 && e.status < 500) || ++tries > 4) throw e;
      await new Promise((r) => setTimeout(r, 1500 * tries));
    }
  }
  onProgress(100);
  await api(`${url}/${id}/finish`, { method: 'POST', notify: 'Vídeo no ar', ownError: true });
}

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
