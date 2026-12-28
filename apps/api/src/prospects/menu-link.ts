import { normalizePhone, phoneVariants } from '../common/phone';

/** O que a loja usa hoje, pelo link que ela mostra no Google. */
export type LinkKind = 'none' | 'whatsapp' | 'social' | 'platform' | 'site' | 'ours';

const WHATSAPP = ['wa.me', 'whatsapp.com', 'wa.link'];
const SOCIAL = ['instagram.com', 'facebook.com', 'fb.com', 'fb.me', 'tiktok.com', 'linktr.ee', 'linkr.bio', 'bio.link', 'beacons.ai', 'drive.google.com', 'docs.google.com', 'share.google', 'canva.site', 'canva.com', 'google.com', 'business.site'];
/** Cardápios e aplicativos de pedido que aparecem na região. */
const PLATFORMS: [string, string][] = [
  ['anota.ai', 'Anota AI'],
  ['cardapioweb.com', 'Cardápio Web'],
  ['goomer.app', 'Goomer'],
  ['goomer.com.br', 'Goomer'],
  ['menudino.com', 'MenuDino'],
  ['takeat.app', 'Takeat'],
  ['querodelivery.com', 'Quero Delivery'],
  ['querodelivery.app.link', 'Quero Delivery'],
  ['ifood.com.br', 'iFood'],
  ['99app.com', '99Food'],
  ['matafoomi.com.br', 'Mata Foomi'],
  ['saipos.com', 'Saipos'],
  ['olaclick.app', 'OlaClick'],
  ['ola.click', 'OlaClick'],
  ['deliverydireto.com.br', 'Delivery Direto'],
  ['neemo.com.br', 'Neemo'],
  ['instadelivery.com.br', 'InstaDelivery'],
  ['sisfood.com.br', 'Sisfood'],
  ['ideliv.com.br', 'Ideliv'],
  ['cardapio.menu', 'cardapio.menu'],
  ['slue.io', 'Slue'],
];

const isOn = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

export function menuLink(website: string | null): { kind: LinkKind; platform: string | null } {
  if (!website) return { kind: 'none', platform: null };
  let host: string;
  try {
    host = new URL(website).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return { kind: 'none', platform: null };
  }
  if (isOn(host, 'oxedelivery.com')) return { kind: 'ours', platform: null };
  if (WHATSAPP.some((d) => isOn(host, d))) return { kind: 'whatsapp', platform: null };
  const platform = PLATFORMS.find(([d]) => isOn(host, d));
  if (platform) return { kind: 'platform', platform: platform[1] };
  if (SOCIAL.some((d) => isOn(host, d))) return { kind: 'social', platform: null };
  return { kind: 'site', platform: null };
}

export interface StoreContact {
  storeName: string;
  tenantName: string;
  brandName: string | null;
  phone: string | null;
  city: string;
  state: string;
}

export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** palavras que não diferenciam uma loja da outra */
const GENERIC = new Set(
  'a o as os e de da do das dos em no na pizzaria pizza restaurante hamburgueria burger burguer lanchonete lanches delivery acaiteria acai sorveteria churrascaria espetaria espetinho pastelaria padaria delicatessen confeitaria bar loja teste'.split(' '),
);
/** "Hamburgueria em Arcoverde - PS Delivery" → "ps" */
export function coreName(name: string, city: string) {
  const skip = new Set(plain(city).split(/\s+/));
  return plain(name)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !GENERIC.has(w) && !skip.has(w))
    .sort()
    .join(' ');
}

/** Já tem loja na plataforma: mesmo telefone, ou mesmo nome na mesma cidade. */
export function ownedChecker(stores: StoreContact[]) {
  const phones = new Set(stores.flatMap((s) => phoneVariants(normalizePhone(s.phone) ?? '')).filter(Boolean));
  const at = (city: string, state: string, core: string) => `${plain(city)}|${state.trim().toUpperCase()}|${core}`;
  const names = new Set(
    stores.flatMap((s) =>
      [s.tenantName, s.brandName]
        .map((n) => coreName(n ?? '', s.city))
        .filter((c) => c.length >= 2)
        .map((c) => at(s.city, s.state, c)),
    ),
  );
  return (p: { name: string; city: string; state: string; phoneNorm: string | null }) => (!!p.phoneNorm && phones.has(p.phoneNorm)) || names.has(at(p.city, p.state, coreName(p.name, p.city)));
}

/** "https://www.instagram.com/minhaloja/?hl=pt" ou "@minhaloja" → "minhaloja" */
export function instagramUser(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  const user = /instagram\.com\/([\w.]+)/i.exec(v)?.[1] ?? /^@?([\w.]+)$/.exec(v)?.[1] ?? null;
  return user && user.length <= 60 && !['p', 'reel', 'reels', 'stories', 'explore', 'tv'].includes(user.toLowerCase()) ? user.toLowerCase() : null;
}
