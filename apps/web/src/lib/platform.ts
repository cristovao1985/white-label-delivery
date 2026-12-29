import { ApiError } from './api';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/** Nome da plataforma (marketplace, landing, área da plataforma). Defina NEXT_PUBLIC_PLATFORM_NAME. */
export const PLATFORM_NAME = process.env.NEXT_PUBLIC_PLATFORM_NAME?.trim() || 'Oxe Delivery';
/** Logo (quadrado amarelo de cantos arredondados, texto preto): o texto grande em cima... */
export const PLATFORM_LOGO_TEXT = process.env.NEXT_PUBLIC_PLATFORM_LOGO_TEXT?.trim() || 'Oxe!';
/** ...e a palavra menor embaixo. */
export const PLATFORM_LOGO_SUB = process.env.NEXT_PUBLIC_PLATFORM_LOGO_SUB?.trim() || 'Delivery';
/** Cor da plataforma (fundo da logo e dos botões) e a cor do texto sobre ela. */
/** Aceita "#FFCC00" ou "FFCC00" (em vários painéis, o # nas variáveis vira comentário e o valor chega vazio). */
export function normalizeColor(value: string | undefined, fallback: string) {
  const v = value?.trim().replace(/^#/, '') ?? '';
  return /^[0-9a-f]{6}$/i.test(v) ? `#${v.toUpperCase()}` : fallback;
}
export const PLATFORM_COLOR = normalizeColor(process.env.NEXT_PUBLIC_PLATFORM_COLOR, '#FFCC00');
export const PLATFORM_INK = '#111111';
/** Variáveis CSS da marca da plataforma (as lojas continuam com as cores de cada cliente). */
export const platformStyle = { '--brand-primary': PLATFORM_COLOR, '--brand-contrast': PLATFORM_INK, '--brand-ink': PLATFORM_COLOR } as Record<string, string>;

/** Sugestões de segmento (o campo aceita qualquer texto). */
export const SEGMENTS = [
  'Pizzaria',
  'Hamburgueria',
  'Lanchonete',
  'Restaurante',
  'Marmitaria',
  'Açaí e sorvetes',
  'Japonês e sushi',
  'Comida árabe',
  'Comida mexicana',
  'Churrascaria e espetinho',
  'Pastelaria',
  'Salgados',
  'Tapiocaria',
  'Creperia',
  'Padaria',
  'Doceria e confeitaria',
  'Cafeteria',
  'Bar e petiscos',
  'Comida saudável',
  'Mercado',
  'Hortifrúti',
  'Açougue',
  'Bebidas e adega',
  'Conveniência',
  'Gás e água',
  'Farmácia',
  'Pet shop',
  'Floricultura',
  'Outro',
];

export const UFS = 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');

/** Sessão e chamadas de uma área própria (plataforma, revenda): separadas da sessão do lojista. */
export function createPlatformApi(tokenKey: string, loginPage: string, loginPath: string) {
  const session = {
    get token() {
      return typeof window === 'undefined' ? null : localStorage.getItem(tokenKey);
    },
    set(token: string) {
      localStorage.setItem(tokenKey, token);
    },
    clear() {
      localStorage.removeItem(tokenKey);
    },
  };

  async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: {
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith(loginPath)) {
    session.clear();
    // fora de componente React: navegação simples
    window.location.href = loginPage;
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg = Array.isArray(body.message) ? body.message.join('\n') : body.message;
    throw new ApiError(res.status, msg ?? 'Erro inesperado');
  }
  return res.status === 204 ? (undefined as T) : res.json();
  }
  return { session, api };
}

export const { session: platformAuth, api: platformApi } = createPlatformApi('dwl.platform.token', '/plataforma/entrar', '/platform/auth/login');

export type RequestStatus = 'new' | 'contacted' | 'approved' | 'rejected';

export const STATUS_LABEL: Record<RequestStatus, string> = {
  new: 'Nova',
  contacted: 'Em contato',
  approved: 'Virou cliente',
  rejected: 'Recusada',
};

export interface SignupRequest {
  id: string;
  businessName: string;
  contactName: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  segment: string;
  storesCount: number;
  message: string | null;
  status: RequestStatus;
  notes: string | null;
  tenantId: string | null;
  createdAt: string;
  updatedAt: string;
  /** enviou logo no formulário (a imagem vem à parte: /platform/signup-requests/:id/logo) */
  hasLogo?: boolean;
  menuUrl?: string | null;
  menuPlatform?: MenuPlatform | null;
  /** bairros onde disse que entrega */
  neighborhoods?: string[] | null;
}

/** De onde vem o cardápio que o cliente já usa (formulário de cadastro). */
export const MENU_PLATFORMS = [
  { id: 'anotaai', label: 'Anota AI' },
  { id: 'cardapioweb', label: 'Cardápio Web' },
  { id: 'ifood', label: 'iFood' },
  { id: 'ideliv', label: 'iDeliv' },
  { id: 'goomer', label: 'Goomer' },
  { id: 'sisfood', label: 'Sisfood' },
  { id: 'whatsapp', label: 'Catálogo do WhatsApp' },
  { id: 'other', label: 'Outra plataforma' },
  { id: 'none', label: 'Ainda não tenho cardápio online' },
] as const;
export type MenuPlatform = (typeof MENU_PLATFORMS)[number]['id'];
export const menuPlatformLabel = (id: string | null | undefined) => MENU_PLATFORMS.find((p) => p.id === id)?.label ?? id ?? '';

export interface PlatformTenant {
  id: string;
  name: string;
  slug: string;
  customDomain: string | null;
  isActive: boolean;
  createdAt: string;
  contactName: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  segment: string | null;
  /** lojas ativas */
  stores: number;
  orders30d: number;
  lastOrderAt: string | null;
  /** integrações e recursos liberados em alguma loja */
  modules: PlatformModule[];
  /** desativado pela plataforma: o revendedor não reativa */
  platformBlocked: boolean;
  resellerId: string | null;
  /** mensalidade por loja definida para este cliente (null: vale o padrão) */
  monthlyPriceCents: number | null;
  billing: { priceCents: number; stores: number; totalCents: number; platformCents: number; resellerCents: number; belowMin: boolean };
}

export const MODULE_LABEL = {
  ifood: 'iFood',
  quero: 'Quero Delivery',
  ninetyNine: '99Food',
  base87: 'Base87',
  kds: 'Monitor da cozinha',
  totem: 'Totem',
  paperTab: 'Comanda de papel',
  tv: 'Oxe TV',
} as const;
export type PlatformModule = keyof typeof MODULE_LABEL;

/** Busca sem acento e por qualquer ordem das palavras; número também acha telefone com máscara. */
export function matches(q: string, fields: (string | null | undefined)[]) {
  const plain = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const text = plain(fields.filter(Boolean).join(' '));
  const numbers = text.replace(/\D/g, '');
  const asPhone = q.replace(/[\s()+-]/g, '');
  if (/^\d{4,}$/.test(asPhone)) return numbers.includes(asPhone);
  return plain(q)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => text.includes(w));
}

/** "Pizzaria do João" -> "pizzaria-do-joao" */
export function slugify(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}
