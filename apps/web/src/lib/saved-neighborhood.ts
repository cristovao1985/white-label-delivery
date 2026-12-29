import type { SavedCustomer } from './cart';
import type { PublicNeighborhood, PublicOrder } from './catalog';
import { PUBLIC_API_URL } from './catalog';
import { recentDeliveries } from './my-orders';
import { fold } from './text';

/** "Bairro São José" e "sao jose" são o mesmo bairro */
const plain = (s: string) => fold(s).replace(/\s+/g, ' ').trim().replace(/^bairro /, '');

/** sem número fica gravado como "S/N" no pedido */
const house = (s?: string | null) => plain(s ?? '').replace(/^s\/?n$/, '');

/** O bairro nesta loja, pelo nome: cada loja tem o seu cadastro (e a sua taxa). Só vale na mesma cidade. */
export function findNeighborhood(list: PublicNeighborhood[], name?: string | null, city?: string | null) {
  if (!name || !city) return undefined;
  return list.find((n) => plain(n.name) === plain(name) && plain(n.city) === plain(city));
}

/** Bairro do endereço lembrado neste aparelho. */
export const savedNeighborhood = (saved: Partial<SavedCustomer>, list: PublicNeighborhood[]) =>
  list.find((n) => n.id === saved.neighborhoodId) ?? findNeighborhood(list, saved.neighborhoodName, saved.neighborhoodCity);

/**
 * Endereço salvo antes de guardarmos o nome do bairro: procura o nome nos últimos pedidos de entrega
 * deste aparelho (em qualquer loja) que foram para a mesma rua e número.
 */
export async function neighborhoodFromOrders(saved: Partial<SavedCustomer>, list: PublicNeighborhood[]) {
  if (!saved.street || saved.neighborhoodName) return undefined;
  for (const o of recentDeliveries(3)) {
    const order: PublicOrder | null = await fetch(`${PUBLIC_API_URL}/public/catalog/${o.tenant}/orders/${o.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const a = order?.deliveryAddress;
    if (a && plain(a.street) === plain(saved.street) && house(a.number) === house(saved.number)) {
      return findNeighborhood(list, a.neighborhood, a.city);
    }
  }
  return undefined;
}
