import type { StorePayment } from './payments';
import { notify } from './notify';
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
const TOKEN_KEY = 'dwl.token';
const SUPPORT_KEY = 'dwl.support';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const AUTH_EVENT = 'dwl-auth';

/** Lê o conteúdo do token (sem validar: quem valida é a API). */
function tokenPayload(token: string | null): Record<string, unknown> | null {
  if (!token) return null;
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
}

export const auth = {
  get token() {
    return typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    localStorage.setItem(TOKEN_KEY, token);
    window.dispatchEvent(new Event(AUTH_EVENT));
  },
  /** Papel de quem entrou (owner, manager, attendant, kitchen). */
  get role(): string | null {
    const r = tokenPayload(this.token)?.role;
    return typeof r === 'string' ? r : null;
  },
  /** Entrou com a senha de primeiro acesso: precisa trocar antes de usar o painel. */
  get mustChangePassword() {
    return tokenPayload(this.token)?.pwc === true;
  },
  /** Para useSyncExternalStore: avisa quando o token muda (nesta aba ou em outra). */
  subscribe(cb: () => void) {
    window.addEventListener(AUTH_EVENT, cb);
    window.addEventListener('storage', cb);
    return () => {
      window.removeEventListener(AUTH_EVENT, cb);
      window.removeEventListener('storage', cb);
    };
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SUPPORT_KEY);
  },
  /**
   * Sessão de suporte (administrador da plataforma no painel do cliente)?
   * Lê o próprio token (campo imp); o nome do cliente fica salvo ao abrir pelo /plataforma.
   */
  get support(): { tenantName: string; expiresAt: number } | null {
    const token = this.token;
    if (!token) return null;
    try {
      const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (!payload.imp) return null;
      const info = JSON.parse(localStorage.getItem(SUPPORT_KEY) ?? '{}');
      return { tenantName: info.tenantName ?? 'cliente', expiresAt: payload.exp * 1000 };
    } catch {
      return null;
    }
  },
  setSupport(token: string, tenantName: string) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(SUPPORT_KEY, JSON.stringify({ tenantName }));
  },
};

const DONE: Record<string, string> = { POST: 'Salvo com sucesso', PUT: 'Alterações salvas', PATCH: 'Alterações salvas', DELETE: 'Excluído com sucesso' };
const FAILED: Record<string, string> = { POST: 'Não foi possível salvar', PUT: 'Não foi possível salvar', PATCH: 'Não foi possível salvar', DELETE: 'Não foi possível excluir' };

/**
 * Chamada à API. Nas ações que gravam (criar, editar, excluir), o painel mostra um aviso no canto
 * superior direito: sucesso com o texto de `notify` (ou um padrão) e, em caso de erro, o motivo.
 * `notify: false` não mostra o aviso de sucesso (ações automáticas ou que já se mostram na tela).
 * `ownError` não mostra o aviso de erro: quem chamou mostra o motivo em outro lugar.
 */
export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown; notify?: string | false; ownError?: boolean } = {}): Promise<T> {
  const { json, headers, notify: notice, ownError, ...rest } = init;
  const method = (rest.method ?? 'GET').toUpperCase();
  const writes = method in DONE && !path.startsWith('/auth/');
  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: {
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(auth.token ? { Authorization: `Bearer ${auth.token}` } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });

  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/')) {
    auth.clear();
    // fora de componente React: navegação simples
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = window.location.pathname.startsWith('/garcom') ? '/garcom' : '/painel/entrar';
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    const msg = Array.isArray(body.message) ? body.message.join('\n') : body.message;
    if (writes && !ownError && res.status !== 401) notify.error(FAILED[method], msg ?? 'Erro inesperado');
    throw new ApiError(res.status, msg ?? 'Erro inesperado');
  }
  if (writes && notice !== false) notify.success(notice ?? DONE[method]);
  return res.status === 204 ? (undefined as T) : res.json();
}

// ------------------------------------------------------------------ tipos

export interface Branding {
  slug?: string;
  /** endereço do catálogo (subdomínio ou domínio próprio), definido pela plataforma */
  customDomain?: string | null;
  displayName: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  coverUrl: string | null;
  /** frase curta abaixo do nome no catálogo */
  tagline?: string | null;
  /** aparência do cardápio: lista (padrão) ou categorias em grade */
  menuLayout?: 'list' | 'grid';
  /** destaques no topo do cardápio */
  showPromos?: boolean;
  showPopular?: boolean;
  primaryColor: string;
  secondaryColor: string;
  fontFamily: string | null;
}

/** Recursos que o administrador da plataforma libera loja por loja. */
export interface StoreModules {
  kds: boolean;
  totem: boolean;
  paperTab: boolean;
  tv: boolean;
}
export type StoreModule = keyof StoreModules;

export interface StoreSummary {
  id: string;
  name: string;
  slug: string;
  city: string;
  state: string;
  isPaused: boolean;
  /** pausa com hora para acabar (vazio = até alguém retomar) */
  pausedUntil?: string | null;
  isActive: boolean;
  /** recursos liberados pela plataforma nesta loja */
  modules?: StoreModules;
  /** plataformas de pedidos liberadas nesta loja */
  platforms?: { ifood: boolean; quero: boolean; ninetyNine: boolean };
  /** loja usa garçons (menu Garçons, campo nos pedidos de mesa) */
  useWaiters?: boolean;
  /** mesas numeradas do salão (0 = não usa) */
  tableCount?: number;
  /** finaliza sozinho o pedido em aberto há mais de 24 horas */
  autoFinishOrders?: boolean;
  /** pede a avaliação pelo WhatsApp quando o pedido é concluído */
  askReview?: boolean;
  /** vende fiado (pagar depois) */
  acceptsTab?: boolean;
  /** formas de pagamento aceitas no cardápio online */
  paymentMethods?: StorePayment[];
  /** bandeiras de vale-refeição aceitas */
  voucherBrands?: string[];
  /** som de pedido novo e se repete até o pedido ser aceito */
  alertSound?: 'chime' | 'bell' | 'phone' | 'alarm' | 'horn' | 'hotel';
  alertRepeat?: boolean;
}

export interface Store extends StoreSummary {
  phone: string | null;
  zipCode: string;
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string;
  latitude: number;
  longitude: number;
  timezone: string;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  acceptsDineIn: boolean;
  deliveryTimeMin: number;
  deliveryTimeMax: number;
  pickupTimeMin: number;
  pickupTimeMax: number;
  minOrderCents: number;
  pizzaPricing?: PizzaPricing;
  /** aparece no marketplace da plataforma */
  showInMarketplace?: boolean;
  /** aceita pedido agendado */
  acceptsScheduled?: boolean;
  /** número do pedido recomeça do 1 todo dia */
  dailyOrderNumbers?: boolean;
  /** pedido do cardápio/app vai direto para preparo */
  autoPrepareCatalog?: boolean;
  /** pedido lançado no painel vai direto para preparo */
  autoPrepareManual?: boolean;
  /** % de taxa de serviço nos pedidos de mesa; null = não cobra */
  serviceFeePercent?: number | null;
  /** service_fee: garçom recebe a taxa; commission: % dele sobre as vendas */
  waiterPayMode?: 'service_fee' | 'commission';
  /** % de comissão sobre os itens que cada pessoa lança; null = não paga */
  staffCommissionPercent?: number | null;
  isOpenNow: boolean;
  openingHours: OpeningHour[];
  specialHours: SpecialHour[];
}

export interface OpeningHour {
  weekday: number;
  opensAt: string;
  closesAt: string;
}

export interface SpecialHour {
  date: string;
  isClosed: boolean;
  opensAt: string | null;
  closesAt: string | null;
  note: string | null;
}

export interface Neighborhood {
  id: string;
  name: string;
  city: string;
  feeCents: number;
  minOrderCents: number | null;
  extraTimeMin: number;
  isActive: boolean;
}

export interface Product {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceCents: number;
  promoPriceCents: number | null;
  /** selo no card do catálogo ("Promoção", "Mais vendido", "Novo"…) */
  badge?: string | null;
  sku: string | null;
  serves: number | null;
  showInCatalog: boolean;
  isAvailable: boolean;
  /** dias em que é vendido (0 = domingo … 6 = sábado); null = todos */
  saleDays?: number[] | null;
  /** tem dias certos de venda e hoje não é um deles */
  offToday?: boolean;
  /** vendido a cada 100 g: o preço é o de 100 g */
  soldByWeight?: boolean;
  /** valor na hora (ex.: self-service por valor): o preço é informado ao lançar */
  openPrice?: boolean;
  sortOrder: number;
  optionGroupIds: string[];
  /** só em categoria de pizza: { sizeId: centavos } */
  sizePrices?: Record<string, number>;
  /** só em categoria de pizza: preço promocional por tamanho { sizeId: centavos } */
  sizePromoPrices?: Record<string, number>;
}

export interface PizzaSize {
  id: string;
  name: string;
  slices: number | null;
  maxFlavors: number;
  sortOrder?: number;
}

export type PizzaPricing = 'highest' | 'average';

export interface Category {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  kind: 'standard' | 'pizza';
  /** tamanhos e sabores: "Pizza", "Açaí" (null = automático) */
  itemLabel?: string | null;
  /** Sabor, Produto ou Opção */
  choiceLabel?: string;
  /** foto da categoria (grade do cardápio); null = usa a do primeiro produto */
  imageUrl?: string | null;
  /** monitor da cozinha: em qual tela os itens aparecem */
  kitchenStation?: 'kitchen' | 'kitchen2' | 'grill' | 'bar' | 'none';
  products: Product[];
  /** só em categoria de pizza */
  sizes?: PizzaSize[];
  categoryGroupIds?: string[];
  optionSizePrices?: Record<string, Record<string, number>>;
}

export interface MenuOption {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  maxQuantity: number;
  isAvailable: boolean;
}

export interface OptionGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  productCount: number;
  options: MenuOption[];
}

export interface Menu {
  categories: Category[];
  optionGroups: OptionGroup[];
  pizzaPricing: PizzaPricing;
}

/** grupos com alguma opção paga: só eles fazem o preço ser "a partir de" (escolher a carne de graça não muda nada) */
export const paidGroupIds = (groups: OptionGroup[]) => new Set(groups.filter((g) => g.options.some((o) => o.isAvailable && o.priceCents > 0)).map((g) => g.id));

/** "Obrigatório · escolha 1", "Opcional · até 3" */
export function describeGroupRule(g: Pick<OptionGroup, 'minSelect' | 'maxSelect'>) {
  if (g.minSelect === 0) return g.maxSelect === 1 ? 'Opcional · até 1' : `Opcional · até ${g.maxSelect}`;
  if (g.minSelect === g.maxSelect) return `Obrigatório · escolha ${g.minSelect}`;
  return `Obrigatório · de ${g.minSelect} a ${g.maxSelect}`;
}

/**
 * Rótulo de uma escolha do item: "Tipo da massa: Média", "Borda: Catupiry".
 * Sabores de pizza aparecem só pelo nome ("½ Calabresa").
 * Evita confusão quando opções têm o mesmo nome de um tamanho (massa Média × pizza Média).
 */
export const optionLabel = (o: { groupName: string; name: string }) => (o.groupName === 'Sabor' ? o.name : `${o.groupName}: ${o.name}`);

// --------------------------------------------------------------- dinheiro

export const formatBRL = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** "7,50" -> 750 · "1.234,50" -> 123450 · "12.00" -> 1200 (ponto como decimal quando não há vírgula) */
export const parseBRL = (value: string) => {
  const v = value.trim().replace(/[^\d.,]/g, '');
  const normalized = v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v;
  return Math.round(Number(normalized) * 100) || 0;
};

export const centsToInput = (cents: number | null | undefined) =>
  cents == null ? '' : (cents / 100).toFixed(2).replace('.', ',');
