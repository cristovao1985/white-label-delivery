import { Body, Controller, Get, Injectable, Module, NotFoundException, BadRequestException, Param, ParseUUIDPipe, Post, Query, UseGuards, ForbiddenException } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsIn, IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { sql } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { DatabaseService } from '../db/database.service';

const Uuid = new ParseUUIDPipe();
export const SETTLE_METHODS = ['cash', 'pix', 'credit_card', 'debit_card', 'payroll', 'other'] as const;
type SettleMethod = (typeof SETTLE_METHODS)[number];

export class TabsQueryDto {
  @IsOptional() @IsIn(['open', 'settled']) status?: 'open' | 'settled';
  /** baixas do período (status settled) */
  @IsOptional() @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
}

export class SettleTabsDto {
  @IsUUID('all', { each: true }) @ArrayMinSize(1) @ArrayMaxSize(500) orderIds: string[];
  /** como pagou: dinheiro (entra na gaveta), Pix, cartão, desconto no salário ou outro */
  @IsIn(SETTLE_METHODS) method: SettleMethod;
  @IsOptional() @IsString() @MaxLength(200) notes?: string;
}

/**
 * Fiado: pedidos com forma de pagamento "Fiado" (pagar depois).
 * Lista o que está em aberto por pessoa e dá baixa; pago em dinheiro, entra na gaveta como reforço.
 */
@Injectable()
export class TabsService {
  constructor(private readonly database: DatabaseService) {}

  list(user: AuthUser, storeId: string, q: TabsQueryDto) {
    const settled = q.status === 'settled';
    return this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select(['id', 'timezone']).where('id', '=', storeId).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      let query = trx
        .selectFrom('orders as o')
        .leftJoin('users as u', 'u.id', 'o.tabSettledBy')
        .select([
          'o.id',
          'o.number',
          'o.placedAt',
          'o.customerName',
          'o.customerPhone',
          'o.totalCents',
          'o.status',
          'o.tabSettledAt as settledAt',
          'o.tabSettledWith as settledWith',
          'u.name as settledByName',
          // mesma pessoa: pelo WhatsApp ou, sem ele, pelo nome
          sql<string>`coalesce(o.customer_phone, lower(trim(o.customer_name)))`.as('person'),
        ])
        .where('o.storeId', '=', storeId)
        .where('o.paymentMethod', '=', 'tab')
        .where('o.status', '<>', 'cancelled');
      if (settled) {
        const from = q.from?.slice(0, 10) ?? sql<string>`((now() AT TIME ZONE ${store.timezone})::date - 30)`;
        const to = q.to?.slice(0, 10) ?? sql<string>`((now() AT TIME ZONE ${store.timezone})::date)`;
        query = query
          .where('o.isPaid', '=', true)
          .where(sql<boolean>`(o.tab_settled_at AT TIME ZONE ${store.timezone})::date BETWEEN ${from}::date AND ${to}::date`)
          .orderBy('o.tabSettledAt', 'desc');
      } else {
        query = query.where('o.isPaid', '=', false).orderBy('o.placedAt', 'asc');
      }
      const orders = await query.limit(1000).execute();

      const map = new Map<string, { person: string; name: string; phone: string | null; orders: number; totalCents: number; since: Date }>();
      for (const o of orders) {
        const g = map.get(o.person) ?? { person: o.person, name: o.customerName, phone: o.customerPhone, orders: 0, totalCents: 0, since: o.placedAt };
        g.orders++;
        g.totalCents += o.totalCents;
        if (o.placedAt < g.since) g.since = o.placedAt;
        g.name = o.customerName; // o nome mais recente
        map.set(o.person, g);
      }
      const people = [...map.values()].sort((a, b) => b.totalCents - a.totalCents);
      return { status: settled ? 'settled' : 'open', people, orders, totalCents: people.reduce((n, p) => n + p.totalCents, 0) };
    });
  }

  settle(user: AuthUser, storeId: string, dto: SettleTabsDto) {
    return this.database.withTenant(user, async (trx) => {
      const orders = await trx
        .selectFrom('orders')
        .select(['id', 'totalCents', 'customerName', 'isPaid', 'status', 'paymentMethod'])
        .where('storeId', '=', storeId)
        .where('id', 'in', dto.orderIds)
        .forUpdate()
        .execute();
      if (orders.length !== new Set(dto.orderIds).size) throw new NotFoundException('Pedido não encontrado nesta loja');
      if (orders.some((o) => o.paymentMethod !== 'tab' || o.isPaid || o.status === 'cancelled'))
        throw new BadRequestException('Algum pedido já foi pago, foi cancelado ou não é fiado. Atualize a lista.');
      const total = orders.reduce((n, o) => n + o.totalCents, 0);

      // pago em dinheiro: entra na gaveta do caixa aberto
      let movementId: string | null = null;
      if (dto.method === 'cash') {
        const reg = await trx.selectFrom('cashRegisters').select('id').where('storeId', '=', storeId).where('closedAt', 'is', null).forUpdate().executeTakeFirst();
        if (!reg) throw new ForbiddenException('O caixa desta loja está fechado: abra o caixa para receber em dinheiro');
        const names = [...new Set(orders.map((o) => o.customerName))].join(', ');
        const m = await trx
          .insertInto('cashMovements')
          .values({
            tenantId: user.tenantId,
            storeId,
            registerId: reg.id,
            kind: 'deposit',
            category: 'tab',
            amountCents: total,
            description: `${names} (${orders.length} pedido${orders.length > 1 ? 's' : ''})${dto.notes?.trim() ? ` · ${dto.notes.trim()}` : ''}`.slice(0, 200),
            createdBy: user.userId,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        movementId = m.id;
      }
      await trx
        .updateTable('orders')
        .set({ isPaid: true, tabSettledAt: sql<Date>`now()`, tabSettledBy: user.userId, tabSettledWith: dto.method })
        .where(
          'id',
          'in',
          orders.map((o) => o.id),
        )
        .execute();
      return { orders: orders.length, totalCents: total, cashMovementId: movementId };
    });
  }
}

/** Fiado da loja: gerente e dono. */
@Controller('stores/:storeId/tabs')
@UseGuards(JwtAuthGuard)
export class TabsController {
  constructor(private readonly tabs: TabsService) {}

  @Get()
  @Roles('owner', 'manager')
  list(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: TabsQueryDto) {
    return this.tabs.list(user, storeId, q);
  }

  @Post('settle')
  @Roles('owner', 'manager')
  settle(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: SettleTabsDto) {
    return this.tabs.settle(user, storeId, dto);
  }
}

@Module({ controllers: [TabsController], providers: [TabsService] })
export class TabsModule {}
