import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { sql } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { brl } from '../common/money';
import { DatabaseService, Trx } from '../db/database.service';
import { chargeLabel, openTabItems, refreshTabOrders, spread, tabItemLabel, undoTabPayments, type TabItem, type TabMethod } from './tab-account';

const Uuid = new ParseUUIDPipe();
/** descontado do acerto do entregador ("courier") só pelo acerto */
export const RECEIVE_METHODS = ['cash', 'pix', 'credit_card', 'debit_card', 'payroll', 'other'] as const;
/** entra dinheiro na loja: precisa do caixa do dia aberto */
const MONEY: TabMethod[] = ['cash', 'pix', 'credit_card', 'debit_card', 'other'];

export class TabsQueryDto {
  @IsOptional() @IsIn(['open', 'settled']) status?: 'open' | 'settled';
  /** recebimentos do período (status settled) */
  @IsOptional() @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
}

export class ReceiveTabDto {
  @IsUUID() customerId: string;
  /** pode ser parcial: quita do item mais antigo para o mais novo */
  @IsInt() @Min(1) @Max(100_000_000) amountCents: number;
  /** só estes itens, pedidos ou lançamentos (vazio = toda a conta) */
  @IsOptional() @IsUUID('all', { each: true }) @ArrayMinSize(1) @ArrayMaxSize(500) orderIds?: string[];
  /** como pagou: dinheiro (entra na gaveta), Pix, cartão, desconto no salário ou outro */
  @IsIn(RECEIVE_METHODS) method: (typeof RECEIVE_METHODS)[number];
  @IsOptional() @IsString() @MaxLength(200) notes?: string;
}

export class ChargeTabDto {
  @IsUUID() customerId: string;
  /** debt: dívida antiga ou cobrança · advance: vale, a loja entregou dinheiro */
  @IsIn(['debt', 'advance']) kind: 'debt' | 'advance';
  @IsInt() @Min(1) @Max(100_000_000) amountCents: number;
  @IsOptional() @IsString() @MaxLength(120) description?: string;
  /** dívida: dia em que foi feita (vazio = hoje) */
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) date?: string;
  /** vale: saiu da gaveta (sangria) ou a loja mandou por Pix */
  @IsOptional() @IsIn(['cash', 'pix']) paidWith?: 'cash' | 'pix';
}

/**
 * Fiado: pedidos com forma de pagamento "Fiado" (pagar depois), na conta de cada pessoa.
 * A venda fica no dia em que foi feita; o dinheiro entra no caixa aberto no dia do pagamento.
 */
@Injectable()
export class TabsService {
  constructor(private readonly database: DatabaseService) {}

  list(user: AuthUser, storeId: string, q: TabsQueryDto) {
    return this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select(['id', 'timezone']).where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      return q.status === 'settled' ? this.received(trx, storeId, store.timezone, q) : this.open(trx, storeId);
    });
  }

  private async open(trx: Trx, storeId: string) {
    const orders = await openTabItems(trx, { storeId });
    const ids = [...new Set(orders.map((o) => o.customerId))];
    const customers = ids.length
      ? await trx.selectFrom('customers').select(['id', 'name', 'phone', 'kind', 'tabLimitCents']).where('id', 'in', ids).execute()
      : [];
    const people = customers
      .map((c) => {
        const mine = orders.filter((o) => o.customerId === c.id);
        return { customerId: c.id, name: c.name, phone: c.phone, kind: c.kind, tabLimitCents: c.tabLimitCents, orders: mine.filter((o) => o.type === 'order').length, charges: mine.filter((o) => o.type === 'charge').length, openCents: mine.reduce((n, o) => n + o.openCents, 0), since: mine[0].placedAt };
      })
      .sort((a, b) => b.openCents - a.openCents);
    return { status: 'open' as const, people, orders, totalCents: people.reduce((n, p) => n + p.openCents, 0) };
  }

  private async received(trx: Trx, storeId: string, timezone: string, q: TabsQueryDto) {
    const from = q.from?.slice(0, 10) ?? sql<string>`((now() AT TIME ZONE ${timezone})::date - 30)`;
    const to = q.to?.slice(0, 10) ?? sql<string>`((now() AT TIME ZONE ${timezone})::date)`;
    const payments = await tabPaymentRows(trx)
      .where('p.storeId', '=', storeId)
      .where(sql<boolean>`(p.created_at AT TIME ZONE ${timezone})::date BETWEEN ${from}::date AND ${to}::date`)
      .limit(1000)
      .execute();
    return { status: 'settled' as const, payments, totalCents: payments.reduce((n, p) => n + p.amountCents, 0) };
  }

  receive(user: AuthUser, storeId: string, dto: ReceiveTabDto) {
    return this.database.withTenant(user, async (trx) => {
      // um recebimento por vez na mesma conta
      const customer = await trx.selectFrom('customers').select(['id', 'name']).where('id', '=', dto.customerId).forUpdate().executeTakeFirst();
      if (!customer) throw new NotFoundException('Cliente não encontrado');
      let open = await openTabItems(trx, { customerId: customer.id, storeId }, true);
      if (dto.orderIds) {
        open = open.filter((o) => dto.orderIds!.includes(o.id));
        if (open.length !== new Set(dto.orderIds).size) throw new BadRequestException('Algum item já foi pago ou cancelado. Atualize a lista.');
      }
      const owed = open.reduce((n, o) => n + o.openCents, 0);
      if (!owed) throw new BadRequestException(`${customer.name} não tem fiado em aberto`);
      if (dto.amountCents > owed) throw new BadRequestException(`O valor é maior que o fiado em aberto (${brl(owed)})`);
      const parts = spread(open, dto.amountCents);

      const registers = trx.selectFrom('cashRegisters').select('id').where('storeId', '=', storeId);
      const register = await registers.where('closedAt', 'is', null).forUpdate().executeTakeFirst();
      if (!register && MONEY.includes(dto.method) && (dto.method === 'cash' || (await registers.limit(1).executeTakeFirst()))) {
        throw new ForbiddenException('O caixa desta loja está fechado. Abra o caixa para receber: o valor entra no caixa de hoje.');
      }

      let movementId: string | null = null;
      if (dto.method === 'cash') {
        const m = await trx
          .insertInto('cashMovements')
          .values({
            tenantId: user.tenantId,
            storeId,
            registerId: register!.id,
            kind: 'deposit',
            category: 'tab',
            amountCents: dto.amountCents,
            description: `${customer.name} (${parts.map((p) => tabItemLabel(p.order)).join(', ')})${dto.notes?.trim() ? ` · ${dto.notes.trim()}` : ''}`.slice(0, 200),
            createdBy: user.userId,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        movementId = m.id;
      }
      const id = await savePayment(trx, user, {
        storeId,
        customerId: customer.id,
        method: dto.method,
        registerId: register?.id ?? null,
        movementId,
        notes: dto.notes?.trim() || null,
        parts,
      });
      return { id, amountCents: dto.amountCents, openCents: owed - dto.amountCents, orders: parts.length, cashMovementId: movementId };
    });
  }

  /** Lança na conta sem pedido. Dívida não mexe no caixa; vale em dinheiro sai da gaveta como sangria. */
  charge(user: AuthUser, storeId: string, dto: ChargeTabDto) {
    return this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select('timezone').where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const customer = await trx.selectFrom('customers').select(['id', 'name']).where('id', '=', dto.customerId).forUpdate().executeTakeFirst();
      if (!customer) throw new NotFoundException('Cliente não encontrado');
      const description = dto.description?.trim() || null;
      const today = new Date().toLocaleDateString('en-CA', { timeZone: store.timezone });
      if (dto.date && dto.date > today) throw new BadRequestException('A data não pode ser depois de hoje');
      if (dto.date && dto.date < '2000-01-01') throw new BadRequestException('Confira a data');
      if (dto.kind === 'advance' && dto.date && dto.date !== today) throw new BadRequestException('O vale entra no dia de hoje. Para um vale antigo, lance como dívida.');
      const inCash = dto.kind === 'advance' && dto.paidWith !== 'pix';
      let registerId: string | null = null;
      let movementId: string | null = null;
      if (inCash) {
        const register = await trx.selectFrom('cashRegisters').select('id').where('storeId', '=', storeId).where('closedAt', 'is', null).forUpdate().executeTakeFirst();
        if (!register) throw new ForbiddenException('O caixa desta loja está fechado. Abra o caixa para dar o vale em dinheiro: ele sai da gaveta de hoje.');
        registerId = register.id;
        const m = await trx
          .insertInto('cashMovements')
          .values({ tenantId: user.tenantId, storeId, registerId, kind: 'withdrawal', category: 'advance', amountCents: dto.amountCents, description: `${customer.name}${description ? ` · ${description}` : ''}`.slice(0, 200), createdBy: user.userId })
          .returning('id')
          .executeTakeFirstOrThrow();
        movementId = m.id;
      }
      const c = await trx
        .insertInto('tabCharges')
        .values({
          tenantId: user.tenantId,
          storeId,
          customerId: customer.id,
          kind: dto.kind,
          amountCents: dto.amountCents,
          description,
          // meio-dia no fuso da loja: o dia não muda em outro fuso
          ...(dto.date && dto.date !== today ? { occurredAt: sql<Date>`(${dto.date}::date + time '12:00') AT TIME ZONE ${store.timezone}` } : {}),
          registerId,
          movementId,
          createdBy: user.userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const openCents = (await openTabItems(trx, { customerId: customer.id, storeId })).reduce((n, i) => n + i.openCents, 0);
      return { id: c.id, openCents, cashMovementId: movementId };
    });
  }

  /** Apaga um lançamento feito errado (a sangria do vale sai junto, se o caixa ainda está aberto). */
  removeCharge(user: AuthUser, storeId: string, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const c = await trx.selectFrom('tabCharges').select(['id', 'customerId']).where('id', '=', id).where('storeId', '=', storeId).executeTakeFirst();
      if (!c) throw new NotFoundException('Lançamento não encontrado');
      // mesma trava do recebimento
      await trx.selectFrom('customers').select('id').where('id', '=', c.customerId).forUpdate().execute();
      const row = await trx
        .selectFrom('tabCharges as t')
        .leftJoin('cashRegisters as r', 'r.id', 't.registerId')
        .select(['t.kind', 't.description', 't.movementId', 'r.closedAt'])
        .where('t.id', '=', id)
        .executeTakeFirst();
      if (!row) throw new NotFoundException('Lançamento não encontrado');
      const paid = await trx.selectFrom('tabPaymentCharges').select('paymentId').where('chargeId', '=', id).limit(1).executeTakeFirst();
      if (paid) throw new BadRequestException('Este lançamento já teve pagamento. Estorne o recebimento antes de apagar.');
      if (row.closedAt) throw new BadRequestException(`O caixa deste vale já foi fechado (${chargeLabel(row)}). Se o dinheiro voltou, use Receber.`);
      await trx.deleteFrom('tabCharges').where('id', '=', id).execute();
      if (row.movementId) await trx.deleteFrom('cashMovements').where('id', '=', row.movementId).execute();
      return { ok: true };
    });
  }

  /** Estorna um recebimento lançado errado: os pedidos voltam a ficar em aberto. */
  undo(user: AuthUser, storeId: string, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const p = await trx
        .selectFrom('tabPayments as p')
        .leftJoin('cashRegisters as r', 'r.id', 'p.registerId')
        .select(['p.id', 'p.method', 'p.movementId', 'p.courierPaymentId', 'r.closedAt'])
        .where('p.id', '=', id)
        .where('p.storeId', '=', storeId)
        .forUpdate('p')
        .executeTakeFirst();
      if (!p) throw new NotFoundException('Recebimento não encontrado');
      if (p.courierPaymentId) throw new BadRequestException('Este fiado foi descontado no acerto do entregador. Estorne o pagamento em Entregadores → Acerto.');
      if (p.closedAt && MONEY.includes(p.method as TabMethod)) {
        throw new BadRequestException('O caixa deste recebimento já foi fechado. Se o dinheiro foi devolvido, lance uma sangria no caixa de hoje.');
      }
      await undoTabPayments(trx, [p.id]);
      if (p.movementId) await trx.deleteFrom('cashMovements').where('id', '=', p.movementId).execute();
      return { ok: true };
    });
  }
}

/** Recebimentos com os pedidos que cada um pagou (mais novo primeiro). */
export const tabPaymentRows = (trx: Trx) =>
  trx
    .selectFrom('tabPayments as p')
    .innerJoin('customers as c', 'c.id', 'p.customerId')
    .leftJoin('users as u', 'u.id', 'p.createdBy')
    .leftJoin('cashRegisters as r', 'r.id', 'p.registerId')
    .select([
      'p.id',
      'p.customerId',
      'c.name',
      'p.amountCents',
      'p.method',
      'p.notes',
      'p.createdAt',
      'u.name as createdByName',
      sql<boolean>`p.courier_payment_id IS NOT NULL`.as('fromCourier'),
      sql<boolean>`r.closed_at IS NOT NULL`.as('registerClosed'),
      sql<{ number: number; cents: number }[] | null>`(SELECT json_agg(json_build_object('number', o.number, 'cents', x.amount_cents) ORDER BY o.placed_at)
        FROM tab_payment_orders x JOIN orders o ON o.id = x.order_id WHERE x.payment_id = p.id)`.as('orders'),
      sql<{ kind: string; description: string | null; cents: number }[] | null>`(SELECT json_agg(json_build_object('kind', t.kind, 'description', t.description, 'cents', x.amount_cents) ORDER BY t.occurred_at)
        FROM tab_payment_charges x JOIN tab_charges t ON t.id = x.charge_id WHERE x.payment_id = p.id)`.as('charges'),
    ])
    .orderBy('p.createdAt', 'desc');

export async function savePayment(
  trx: Trx,
  user: AuthUser,
  p: {
    storeId: string;
    customerId: string;
    method: TabMethod;
    registerId: string | null;
    movementId?: string | null;
    courierPaymentId?: string;
    notes: string | null;
    parts: { order: Pick<TabItem, 'id' | 'type'>; cents: number }[];
  },
) {
  const { parts, ...values } = p;
  const { id } = await trx
    .insertInto('tabPayments')
    .values({ ...values, tenantId: user.tenantId, createdBy: user.userId, amountCents: parts.reduce((n, x) => n + x.cents, 0) })
    .returning('id')
    .executeTakeFirstOrThrow();
  const base = { paymentId: id, tenantId: user.tenantId, storeId: p.storeId };
  const orders = parts.filter((x) => x.order.type === 'order');
  const charges = parts.filter((x) => x.order.type === 'charge');
  if (orders.length) await trx.insertInto('tabPaymentOrders').values(orders.map((x) => ({ ...base, orderId: x.order.id, amountCents: x.cents }))).execute();
  if (charges.length) await trx.insertInto('tabPaymentCharges').values(charges.map((x) => ({ ...base, chargeId: x.order.id, amountCents: x.cents }))).execute();
  await refreshTabOrders(trx, orders.map((x) => x.order.id));
  return id;
}

/** Fiado da loja: gerente e dono. */
@Controller('stores/:storeId/tabs')
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager')
export class TabsController {
  constructor(private readonly tabs: TabsService) {}

  @Get()
  @Roles('owner', 'manager')
  list(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: TabsQueryDto) {
    return this.tabs.list(user, storeId, q);
  }

  @Post('receive')
  @Roles('owner', 'manager')
  receive(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: ReceiveTabDto) {
    return this.tabs.receive(user, storeId, dto);
  }

  @Post('charges')
  @Roles('owner', 'manager')
  charge(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: ChargeTabDto) {
    return this.tabs.charge(user, storeId, dto);
  }

  @Delete('charges/:id')
  @HttpCode(200)
  @Roles('owner', 'manager')
  removeCharge(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string) {
    return this.tabs.removeCharge(user, storeId, id);
  }

  @Delete('payments/:id')
  @HttpCode(200)
  @Roles('owner', 'manager')
  undo(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string) {
    return this.tabs.undo(user, storeId, id);
  }
}

@Module({ controllers: [TabsController], providers: [TabsService] })
export class TabsModule {}
