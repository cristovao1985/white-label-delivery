import { catalogUrl } from './catalog-link';

type Brand = { slug?: string | null; customDomain?: string | null };
/** Página em que o cliente avalia o pedido. */
export const reviewUrl = (brand: Brand, orderId: string) => `${catalogUrl(brand)}/avaliar/${orderId}`;
/** Convite que vai no fim da mensagem de pedido concluído. */
export const reviewInvite = (brand: Brand, orderId: string) => `Como foi? Toque para dar sua nota, leva menos de um minuto:\n${reviewUrl(brand, orderId)}`;
/** Apps com avaliação própria: o cliente avalia por lá. */
export const ASKS_ELSEWHERE = new Set<string>(['ifood', 'ninety_nine_food', 'quero', 'rappi', 'aiqfome']);
