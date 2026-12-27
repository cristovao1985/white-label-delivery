import { BadRequestException } from '@nestjs/common';
import { sql } from 'kysely';
import type { Trx } from '../db/database.service';
import { phoneKey } from './phone';

/** Casa sem número: "s/n", como nos pedidos do iFood e da 99Food. */
export const houseNumber = (n?: string | null) => n?.trim() || 's/n';

/** Sem telefone válido de DDD + número: compara os dígitos como estão. */
const samePhone = (column: string, phone: string) => {
  const key = phoneKey(phone);
  return key ? sql<boolean>`phone_key(${sql.ref(column)}) = ${key}` : sql<boolean>`${sql.ref(column)} = ${phone}`;
};

/** Cadastro que já existe para o telefone (com ou sem o 55 e o 9 é o mesmo). */
export const customerByPhone = (trx: Trx, tenantId: string, phone: string) =>
  trx
    .selectFrom('customers')
    .select(['id', 'name', 'kind', 'editedAt'])
    .where('tenantId', '=', tenantId)
    .where(samePhone('phone', phone))
    .orderBy(sql`phone = ${phone}`, 'desc')
    .orderBy('createdAt')
    .limit(1)
    .executeTakeFirst();

/**
 * Cadastro do cliente pelo telefone (com ou sem o 55 e o 9 é o mesmo). Cria se não existe.
 * Nome: vale o do último pedido, a não ser no cadastro corrigido no painel e no de funcionário ou entregador.
 */
export async function saveCustomer(trx: Trx, tenantId: string, name: string, phone: string): Promise<string> {
  const found = await customerByPhone(trx, tenantId, phone);
  if (found) {
    if (found.kind === 'customer' && !found.editedAt && found.name !== name) await trx.updateTable('customers').set({ name }).where('id', '=', found.id).execute();
    return found.id;
  }
  const c = await trx
    .insertInto('customers')
    .values({ tenantId, name, phone })
    // dois pedidos do mesmo cliente novo ao mesmo tempo
    .onConflict((oc) => oc.columns(['tenantId', 'phone']).doUpdateSet({ phone }))
    .returning('id')
    .executeTakeFirstOrThrow();
  // o telefone é de um entregador da loja: a conta é dele
  await trx
    .updateTable('customers')
    .set({
      kind: 'courier',
      courierId: sql<string>`(SELECT k.id FROM couriers k WHERE k.tenant_id = ${tenantId} AND ${samePhone('k.phone', phone)} ORDER BY k.is_active DESC LIMIT 1)`,
    })
    .where('id', '=', c.id)
    .where(
      sql<boolean>`EXISTS (SELECT 1 FROM couriers k WHERE k.tenant_id = ${tenantId} AND ${samePhone('k.phone', phone)}
        AND NOT EXISTS (SELECT 1 FROM customers x WHERE x.courier_id = k.id))`,
    )
    .execute();
  return c.id;
}

/** Conta do entregador: a já ligada a ele, a do mesmo telefone ou uma nova. */
export async function courierCustomer(trx: Trx, tenantId: string, courierId: string): Promise<string> {
  const linked = await trx.selectFrom('customers').select('id').where('courierId', '=', courierId).executeTakeFirst();
  if (linked) return linked.id;
  const courier = await trx.selectFrom('couriers').select(['id', 'name', 'phone']).where('id', '=', courierId).executeTakeFirst();
  if (!courier) throw new BadRequestException('Entregador não encontrado');
  const id = await saveCustomer(trx, tenantId, courier.name, courier.phone.replace(/\D/g, ''));
  await trx.updateTable('customers').set({ courierId, kind: 'courier' }).where('id', '=', id).execute();
  return id;
}

/** Nome que não é de ninguém: a mesa, a comanda ou o texto que o sistema põe. */
const NOT_A_NAME = /^(mesa|comanda|balc[aã]o|consumo no balc[aã]o|retirada no balc[aã]o|cliente|cliente balc[aã]o|consumidor|avulso)\b[\s\d#.-]*$/i;

/**
 * Pedido só com o nome, sem telefone: guarda o nome no cadastro. O mesmo nome sem telefone é a mesma pessoa.
 * null = não é nome de gente ("Mesa 5") ou há mais de um cadastro igual, e aí não dá para saber quem é.
 */
export async function saveCustomerName(trx: Trx, tenantId: string, rawName: string): Promise<string | null> {
  const name = rawName.trim();
  if (name.length < 2 || !/\p{L}{2}/u.test(name) || NOT_A_NAME.test(name)) return null;
  // dois pedidos com o mesmo nome novo ao mesmo tempo: um espera o outro
  await sql`SELECT pg_advisory_xact_lock(hashtextextended('cliente:' || ${tenantId} || search_norm(${name}), 0))`.execute(trx);
  const same = await trx
    .selectFrom('customers')
    .select('id')
    .where('tenantId', '=', tenantId)
    .where('kind', '=', 'customer')
    .where('phone', 'is', null)
    .where(sql<boolean>`search_norm(trim(name)) = search_norm(${name})`)
    .limit(2)
    .execute();
  if (same.length) return same.length === 1 ? same[0].id : null;
  return (await trx.insertInto('customers').values({ tenantId, name }).returning('id').executeTakeFirstOrThrow()).id;
}

export interface TabPerson {
  id?: string;
  courierId?: string;
  name: string;
  phone: string | null;
}

/** Dono da conta de fiado: escolhido na lista, pelo telefone ou pelo nome (cria o cadastro se for a primeira vez). */
export async function tabCustomer(trx: Trx, tenantId: string, p: TabPerson): Promise<string> {
  if (p.id) {
    const c = await trx.selectFrom('customers').select('id').where('id', '=', p.id).executeTakeFirst();
    if (!c) throw new BadRequestException('Cliente não encontrado');
    return c.id;
  }
  if (p.courierId) return courierCustomer(trx, tenantId, p.courierId);
  if (p.phone) return saveCustomer(trx, tenantId, p.name, p.phone);
  // só o nome: quem não tem telefone no cadastro, funcionário ou entregador com o mesmo nome
  const same = await trx
    .selectFrom('customers')
    .select('id')
    .where('tenantId', '=', tenantId)
    .where(sql<boolean>`search_norm(trim(name)) = search_norm(${p.name.trim()})`)
    .where((eb) => eb.or([eb('phone', 'is', null), eb('kind', '<>', 'customer')]))
    .limit(2)
    .execute();
  if (same.length > 1) throw new BadRequestException(`Há mais de um cadastro com o nome "${p.name.trim()}". Escolha a pessoa na lista ao digitar o nome.`);
  if (same.length) return same[0].id;
  const courier = await trx
    .selectFrom('couriers')
    .select('id')
    .where('tenantId', '=', tenantId)
    .where('isActive', '=', true)
    .where(sql<boolean>`search_norm(trim(name)) = search_norm(${p.name.trim()})`)
    .limit(2)
    .execute();
  if (courier.length === 1) return courierCustomer(trx, tenantId, courier[0].id);
  const c = await trx.insertInto('customers').values({ tenantId, name: p.name.trim() }).returning('id').executeTakeFirstOrThrow();
  return c.id;
}
