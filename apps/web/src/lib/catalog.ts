import type { PublicCoupon } from './coupons';
import type { PointsRules } from './points';
import type { StorePayment } from './payments';
import type { Branding, OpeningHour } from './api';

// Tipos e acesso às rotas públicas do catálogo (sem login)

export const PUBLIC_API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';
/** No servidor pode ser um endereço interno (ex.: http://api:3001/api) */
export const SERVER_API_URL = process.env.API_URL ?? PUBLIC_API_URL;

export type PublicBranding = Omit<Branding, 'faviconUrl'> & { faviconUrl: string | null };

export interface PublicStoreSummary {
  name: string;
  slug: string;
  phone: string | null;
  street: string;
  number: string;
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
  /** aceita pedido agendado (dá para agendar mesmo fechada) */
  acceptsScheduled?: boolean;
  /** formas de pagamento aceitas e bandeiras de vale-refeição */
  paymentMethods?: StorePayment[];
  voucherBrands?: string[];
}

export interface PublicTenant {
  slug: string;
  branding: PublicBranding;
  stores: PublicStoreSummary[];
}

export interface PublicProduct {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceCents: number;
  promoPriceCents: number | null;
  /** só quando o preço vem da escolha obrigatória (tamanho...): o menor valor; 0 = só escolhendo */
  fromCents?: number;
  /** false = tem opções, mas nenhuma é paga: o preço não muda, então nada de "a partir de" */
  hasPaidOptions?: boolean;
  /** selo no card ("Promoção", "Mais vendido", "Novo"…) */
  badge?: string | null;
  serves: number | null;
  isAvailable: boolean;
  /** dias em que é vendido (0 = domingo … 6 = sábado); null = todos */
  saleDays?: number[] | null;
  /** tem dias certos de venda e hoje não é um deles */
  offToday?: boolean;
  /** vendido a cada 100 g: o preço é o de 100 g */
  soldByWeight?: boolean;
  optionGroupIds: string[];
  /** só em categoria de pizza: { sizeId: centavos } (já com a promoção, quando há) */
  sizePrices?: Record<string, number>;
  /** só os tamanhos em promoção: { sizeId: preço normal } (aparece riscado) */
  sizeRegularPrices?: Record<string, number>;
}

export interface PublicOptionGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: {
    id: string;
    name: string;
    description: string | null;
    priceCents: number;
    maxQuantity: number;
    isAvailable: boolean;
    /** preço por tamanho de pizza (borda mais cara na grande etc.) */
    sizePrices?: Record<string, number>;
  }[];
}

export interface PublicNeighborhood {
  id: string;
  name: string;
  city: string;
  feeCents: number;
  minOrderCents: number | null;
  extraTimeMin: number;
}

export interface PublicMenu {
  tenantSlug: string;
  /** cliente com uma loja só: o link dispensa o nome da unidade */
  onlyStore?: boolean;
  branding: PublicBranding;
  store: PublicStoreSummary & { timezone: string; openingHours: OpeningHour[]; pizzaPricing: 'highest' | 'average' };
  categories: {
    id: string;
    name: string;
    description: string | null;
    kind: 'standard' | 'pizza';
    itemLabel?: string | null;
    choiceLabel?: string;
    /** foto da categoria (grade); null = usa a do primeiro produto */
    imageUrl?: string | null;
    products: PublicProduct[];
    sizes?: { id: string; name: string; slices: number | null; maxFlavors: number }[];
    categoryGroupIds?: string[];
  }[];
  optionGroups: PublicOptionGroup[];
  neighborhoods: PublicNeighborhood[];
  /** cupons que a loja mostra no catálogo */
  coupons?: PublicCoupon[];
  /** produtos mais vendidos da loja (para o "Peça também") */
  popular?: string[];
  /** cartão fidelidade da marca (null = não usa) */
  loyalty?: LoyaltyRules | null;
  /** programa de pontos da marca (null = não usa) */
  points?: PointsRules | null;
}

export interface LoyaltyRules {
  ordersRequired: number;
  rewardCents: number;
  minOrderCents: number;
}

/** Selos de um telefone: stamps = pedidos contados para o próximo prêmio; available = prêmios para usar */
export interface LoyaltyStatus extends LoyaltyRules {
  stamps: number;
  available: number;
}

export type OrderStatus = 'placed' | 'preparing' | 'dispatch' | 'completed' | 'cancelled';

export interface PublicOrder {
  id: string;
  number: number;
  status: OrderStatus;
  type: 'delivery' | 'pickup' | 'dine_in';
  customerName: string;
  deliveryAddress: { street: string; number: string; complement: string | null; neighborhood: string; city: string } | null;
  tableLabel: string | null;
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  couponCode?: string | null;
  totalCents: number;
  paymentMethod: StorePayment;
  /** bandeira do vale-refeição */
  paymentBrand?: string | null;
  changeForCents: number | null;
  notes: string | null;
  cancelReason: string | null;
  placedAt: string;
  preparingAt: string | null;
  dispatchedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  estimatedDeliveryAt: string | null;
  /** pedido agendado: quando o cliente quer receber/retirar */
  scheduledFor?: string | null;
  /** usou o prêmio do cartão fidelidade (o valor está em discountCents) */
  loyaltyReward?: boolean;
  review?: { rating: number; comment: string | null } | null;
  canReview?: boolean;
  loyalty?: LoyaltyStatus | null;
  /** usou pontos: o prêmio (o valor está em discountCents) */
  pointsUsed?: number;
  pointsReward?: string | null;
  /** saldo do cliente e o que este pedido rendeu (null = a marca não usa pontos) */
  points?: { balance: number; earned: number } | null;
  storeName: string;
  storeSlug: string;
  storePhone: string | null;
  /** em entrega: a rota já saiu? quantas paradas antes desta? (next = é a próxima) */
  route?: { started: boolean; departedAt: string | null; stopsBefore: number; next: boolean; courierFirstName: string | null } | null;
  items: { name: string; quantity: number; soldByWeight?: boolean; unitPriceCents: number; totalCents: number; notes: string | null; options: { groupName: string; name: string; quantity: number }[] }[];
}

/** Pedido na página de avaliação */
export interface ReviewableOrder {
  id: string;
  number: number;
  status: OrderStatus;
  placedAt: string;
  storeName: string;
  storeSlug: string;
  items: { name: string; quantity: number; soldByWeight?: boolean }[];
  review: { rating: number; comment: string | null } | null;
  canReview: boolean;
}

/** Busca no servidor (Server Components). Retorna null em 404. */
export async function fetchPublic<T>(path: string): Promise<T | null> {
  const res = await fetch(`${SERVER_API_URL}/public/catalog${path}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Falha ao carregar o catálogo (${res.status})`);
  return res.json();
}

/** Variáveis CSS da marca para aplicar no servidor, sem "piscar" a cor padrão. */
export function brandStyle(b: Pick<PublicBranding, 'primaryColor' | 'secondaryColor'>) {
  const n = parseInt(b.primaryColor.slice(1), 16);
  const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const contrast = (r * 299 + g * 587 + bl * 114) / 1000 > 150 ? '#111111' : '#ffffff';
  return {
    '--brand-primary': b.primaryColor,
    '--brand-secondary': b.secondaryColor,
    '--brand-contrast': contrast,
  } as React.CSSProperties;
}
