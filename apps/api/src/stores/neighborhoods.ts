import { fold } from '../common/fold';
import type { Trx } from '../db/database.service';

/** Cadastra vários bairros numa loja, pulando os repetidos. Sem taxa, entram desativados (ninguém pede com entrega grátis por engano). */
export async function insertNeighborhoods(
  trx: Trx,
  { tenantId, storeId, city, names, feeCents }: { tenantId: string; storeId: string; city: string; names: string[]; feeCents?: number | null },
) {
  const current = await trx.selectFrom('deliveryNeighborhoods').select(['name', 'city']).where('storeId', '=', storeId).execute();
  const seen = new Set(current.filter((n) => fold(n.city) === fold(city)).map((n) => fold(n.name)));
  const fresh = names.filter((n) => !seen.has(fold(n)) && seen.add(fold(n)));
  if (!fresh.length) return 0;
  await trx
    .insertInto('deliveryNeighborhoods')
    .values(fresh.map((name) => ({ tenantId, storeId, city: city.trim(), name, feeCents: feeCents ?? 0, isActive: feeCents != null })))
    .execute();
  return fresh.length;
}
