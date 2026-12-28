import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { sql } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { phoneKey } from '../common/phone';
import { DatabaseService, Trx } from '../db/database.service';
import { chargePaidCents, openTabItems, tabPaidCents } from '../tabs/tab-account';
import { tabPaymentRows } from '../tabs/tabs.module';

const Uuid = new ParseUUIDPipe();
const KINDS = ['customer', 'employee', 'courier'] as const;
const MAX_EXPORT = 20_000;

export class CustomersQueryDto {
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @IsIn(KINDS) kind?: (typeof KINDS)[number];
  /** só quem deve */
  @IsOptional() @IsIn(['1']) owing?: string;
  @IsOptional() @IsIn(['recent', 'name', 'spent', 'owing']) sort?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) offset?: string;
}

export class CustomerDto {
  @IsString() @MinLength(2, { message: 'Informe o nome' }) @MaxLength(80) name: string;
  /** vazio: sem telefone */
  @IsOptional() @Matches(/^([\d\s()+-]{8,20})?$/, { message: 'Telefone inválido' }) phone?: string | null;
  @IsIn(KINDS) kind: (typeof KINDS)[number];
  /** entregador cadastrado: o fiado dele pode ser descontado no acerto das entregas */
  @IsOptional() @IsUUID() courierId?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) tabLimitCents?: number | null;
  @IsOptional() @IsString() @MaxLength(500) notes?: string | null;
}

/**
 * Clientes da loja: quem já pediu nela e os cadastros feitos no painel (funcionários e entregadores inclusive).
 * O cadastro vale para o negócio todo; pedidos e fiado mostrados são os da loja escolhida.
 */
@Injectable()
export class CustomersService {
  constructor(private readonly database: DatabaseService) {}

  list(user: AuthUser, storeId: string, f: CustomersQueryDto, page: { limit: number; offset: number }) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const term = f.q?.trim() ?? '';
      const digits = term.replace(/\D/g, '');
      const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const owed = sql<number>`(coalesce(s.open_cents, 0) + coalesce(l.open_cents, 0))`;
      const base = trx
        .with('s', (db) =>
          db
            .selectFrom('orders as o')
            .select([
              'o.customerId',
              sql<number>`count(*) FILTER (WHERE o.status <> 'cancelled')::int`.as('orders'),
              sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE o.status <> 'cancelled'), 0)::bigint::float8`.as('spentCents'),
              sql<Date>`max(o.placed_at)`.as('lastOrderAt'),
              sql<number>`coalesce(sum(o.total_cents - ${tabPaidCents}) FILTER (WHERE o.payment_method = 'tab' AND NOT o.is_paid AND o.status <> 'cancelled'), 0)::int`.as('openCents'),
            ])
            .where('o.storeId', '=', storeId)
            .where('o.customerId', 'is not', null)
            .groupBy('o.customerId'),
        )
        // dívida antiga, cobrança e vale lançados na conta
        .with('l', (db) =>
          db
            .selectFrom('tabCharges as t')
            .select(['t.customerId', sql<number>`sum(t.amount_cents - ${chargePaidCents})::int`.as('openCents')])
            .where('t.storeId', '=', storeId)
            .groupBy('t.customerId'),
        )
        .selectFrom('customers as c')
        .leftJoin('s', 's.customerId', 'c.id')
        .leftJoin('l', 'l.customerId', 'c.id')
        // quem só pediu em outra loja do negócio não aparece aqui
        .where((eb) => eb.or([eb('s.customerId', 'is not', null), eb('l.customerId', 'is not', null), eb('c.editedAt', 'is not', null), eb('c.kind', '<>', 'customer')]))
        .$if(!!f.kind, (q) => q.where('c.kind', '=', f.kind!))
        .$if(!!f.owing, (q) => q.where(owed, '>', 0))
        .$if(!!term, (q) =>
          q.where((eb) =>
            eb.or([
              sql<boolean>`search_norm(c.name) LIKE search_norm(${like})`,
              ...(digits.length >= 3 && /^[\d\s()+#-]+$/.test(term) ? [eb('c.phone', 'like', `%${digits}%`)] : []),
            ]),
          ),
        );
      const order = { name: sql`search_norm(c.name)`, spent: sql`s.spent_cents DESC NULLS LAST`, owing: sql`${owed} DESC`, recent: sql`s.last_order_at DESC NULLS LAST` }[
        f.sort ?? 'recent'
      ]!;
      const [rows, sum] = await Promise.all([
        base
          .select([
            'c.id', 'c.name', 'c.phone', 'c.kind', 'c.courierId', 'c.tabLimitCents', 'c.notes', 'c.createdAt', 's.lastOrderAt',
            sql<number>`coalesce(s.orders, 0)`.as('orders'),
            sql<number>`coalesce(s.spent_cents, 0)`.as('spentCents'),
            owed.as('openCents'),
          ])
          .orderBy(order)
          .orderBy('c.createdAt', 'desc')
          .orderBy('c.id')
          .limit(page.limit)
          .offset(page.offset)
          .execute(),
        base
          .select([sql<number>`count(*)::int`.as('count'), sql<number>`count(*) FILTER (WHERE ${owed} > 0)::int`.as('owing'), sql<number>`coalesce(sum(${owed}), 0)::int`.as('openCents')])
          .executeTakeFirstOrThrow(),
      ]);
      return { ...sum, customers: rows };
    });
  }

  /** Ficha: cadastro, números na loja, últimos endereços e pedidos e a conta de fiado. */
  get(user: AuthUser, storeId: string, id: string) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      const customer = await trx
        .selectFrom('customers as c')
        .leftJoin('couriers as k', 'k.id', 'c.courierId')
        .select(['c.id', 'c.name', 'c.phone', 'c.kind', 'c.courierId', 'k.name as courierName', 'c.tabLimitCents', 'c.notes', 'c.createdAt'])
        .where('c.id', '=', id)
        .executeTakeFirst();
      if (!customer) throw new NotFoundException('Cliente não encontrado');
      const mine = () => trx.selectFrom('orders as o').where('o.storeId', '=', storeId).where('o.customerId', '=', id);
      const [stats, orders, addresses, open, payments] = await Promise.all([
        mine()
          .select([
            sql<number>`count(*) FILTER (WHERE o.status <> 'cancelled')::int`.as('orders'),
            sql<number>`count(*) FILTER (WHERE o.status = 'cancelled')::int`.as('cancelled'),
            sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE o.status <> 'cancelled'), 0)::bigint::float8`.as('spentCents'),
            sql<Date | null>`min(o.placed_at)`.as('firstOrderAt'),
            sql<Date | null>`max(o.placed_at)`.as('lastOrderAt'),
          ])
          .executeTakeFirstOrThrow(),
        mine()
          .select(['o.id', 'o.number', 'o.placedAt', 'o.status', 'o.channel', 'o.type', 'o.tableLabel', 'o.paymentMethod', 'o.paymentParts', 'o.isPaid', 'o.totalCents', tabPaidCents.as('tabPaidCents')])
          .orderBy('o.placedAt', 'desc')
          .limit(30)
          .execute(),
        mine()
          .select([sql<Record<string, string | null>>`(array_agg(o.delivery_address ORDER BY o.placed_at DESC))[1]`.as('address'), sql<Date>`max(o.placed_at)`.as('lastAt')])
          .where('o.deliveryAddress', 'is not', null)
          .groupBy(sql`lower(trim(o.delivery_address->>'street')), lower(trim(o.delivery_address->>'number')), lower(trim(coalesce(o.delivery_address->>'complement', '')))`)
          .orderBy(sql`max(o.placed_at)`, 'desc')
          .limit(3)
          .execute(),
        openTabItems(trx, { customerId: id, storeId }),
        tabPaymentRows(trx).where('p.customerId', '=', id).where('p.storeId', '=', storeId).limit(50).execute(),
      ]);
      return { ...customer, stats, orders, addresses: addresses.map((a) => a.address), tab: { openCents: open.reduce((n, o) => n + o.openCents, 0), orders: open, payments } };
    });
  }

  async save(user: AuthUser, dto: CustomerDto, id?: string) {
    return this.database.withTenant(user, async (trx) => {
      const phone = dto.phone?.replace(/\D/g, '') || null;
      if (phone && phone.length < 10) throw new BadRequestException('Informe o telefone com DDD');
      if (phone) {
        const same = await trx
          .selectFrom('customers')
          .select(['id', 'name'])
          .where(sql<boolean>`phone_key(phone) = ${phoneKey(phone)}`)
          .where('id', '<>', id ?? '00000000-0000-0000-0000-000000000000')
          .limit(1)
          .executeTakeFirst();
        if (same) throw new ConflictException(`Este telefone já é de ${same.name}`);
      }
      const courierId = dto.kind === 'courier' ? (dto.courierId ?? null) : null;
      if (courierId) {
        const courier = await trx.selectFrom('couriers').select('id').where('id', '=', courierId).executeTakeFirst();
        if (!courier) throw new BadRequestException('Entregador não encontrado');
        const taken = await trx.selectFrom('customers').select(['id', 'name']).where('courierId', '=', courierId).executeTakeFirst();
        if (taken && taken.id !== id) throw new ConflictException(`Este entregador já tem a conta de ${taken.name}`);
      }
      const values = { name: dto.name.trim(), phone, kind: dto.kind, courierId, tabLimitCents: dto.tabLimitCents ?? null, notes: dto.notes?.trim() || null, editedAt: new Date() };
      if (id) {
        const r = await trx.updateTable('customers').set(values).where('id', '=', id).executeTakeFirst();
        if (!r.numUpdatedRows) throw new NotFoundException('Cliente não encontrado');
        return { id };
      }
      return trx.insertInto('customers').values({ ...values, tenantId: user.tenantId }).returning('id').executeTakeFirstOrThrow();
    });
  }

  /** Só cadastro sem pedido nem fiado (lançado por engano). */
  async remove(user: AuthUser, id: string) {
    await this.database
      .withTenant(user, async (trx) => {
        const paid = await trx.selectFrom('tabPayments').select('id').where('customerId', '=', id).limit(1).executeTakeFirst();
        const charge = await trx.selectFrom('tabCharges').select('id').where('customerId', '=', id).limit(1).executeTakeFirst();
        if (paid || charge) throw new BadRequestException('Este cadastro tem conta de fiado e não pode ser excluído');
        const r = await trx.deleteFrom('customers').where('id', '=', id).executeTakeFirst();
        if (!r.numDeletedRows) throw new NotFoundException('Cliente não encontrado');
      })
      .catch((e: { code?: string }) => {
        if (e.code === '23503') throw new BadRequestException('Este cliente tem pedidos e não pode ser excluído');
        throw e;
      });
  }

  private async assertStore(trx: Trx, storeId: string) {
    const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');
  }
}

/** Clientes: gerente e dono (o atendente acha o cliente no Novo pedido). */
@Controller()
@UseGuards(JwtAuthGuard)
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get('stores/:storeId/customers')
  @Roles('owner', 'manager')
  list(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: CustomersQueryDto) {
    return this.customers.list(user, storeId, q, { limit: 50, offset: Number(q.offset ?? 0) });
  }

  @Get('stores/:storeId/customers/export')
  @Roles('owner', 'manager')
  all(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: CustomersQueryDto) {
    return this.customers.list(user, storeId, q, { limit: MAX_EXPORT, offset: 0 });
  }

  @Get('stores/:storeId/customers/:id/account')
  @Roles('owner', 'manager')
  get(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string) {
    return this.customers.get(user, storeId, id);
  }

  @Post('customers')
  @Roles('owner', 'manager')
  create(@CurrentUser() user: AuthUser, @Body() dto: CustomerDto) {
    return this.customers.save(user, dto);
  }

  @Patch('customers/:id')
  @Roles('owner', 'manager')
  update(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: CustomerDto) {
    return this.customers.save(user, dto, id);
  }

  @Delete('customers/:id')
  @HttpCode(204)
  @Roles('owner', 'manager')
  remove(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.customers.remove(user, id);
  }
}

@Module({ controllers: [CustomersController], providers: [CustomersService] })
export class CustomersModule {}
