import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, NotEquals } from 'class-validator';
import { sql } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { isStoreRestricted } from '../common/store-scope';
import { DatabaseService, Trx } from '../db/database.service';
import { pointsBalance, rewardLabel } from './points';

const Uuid = new ParseUUIDPipe();
const PERIODS = ['7', '30', '90', 'all'] as const;

class SaveProgramDto {
  @IsBoolean() isActive: boolean;
  @IsInt() @Min(1) @Max(100) pointsPerReal: number;
  @IsInt() @Min(0) @Max(100_000) welcomePoints: number;
  @IsOptional() @IsInt() @Min(7, { message: 'A validade é de pelo menos 7 dias' }) @Max(1095) validDays?: number | null;
  @IsBoolean() countStoreOrders: boolean;
}

class RewardDto {
  @IsIn(['discount', 'product', 'free_delivery']) kind: 'discount' | 'product' | 'free_delivery';
  @IsInt() @Min(1) @Max(1_000_000) points: number;
  @IsOptional() @IsInt() @Min(100, { message: 'O valor é a partir de R$ 1,00' }) @Max(100_000_00) discountCents?: number | null;
  @IsOptional() @IsUUID() productId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class OverviewDto {
  @IsOptional() @IsIn(PERIODS) days?: (typeof PERIODS)[number];
}

class AdjustDto {
  @IsInt() @NotEquals(0) @Min(-1_000_000) @Max(1_000_000) points: number;
  @IsString() @MinLength(3, { message: 'Escreva o motivo' }) @MaxLength(200) reason: string;
}

@Injectable()
export class PointsService {
  constructor(private readonly database: DatabaseService) {}

  get(user: AuthUser) {
    return this.database.withTenant(user, (trx) => this.read(trx));
  }

  private async read(trx: Trx) {
    const [program, rewards] = await Promise.all([
      trx.selectFrom('pointsPrograms').select(['isActive', 'pointsPerReal', 'welcomePoints', 'validDays', 'countStoreOrders', 'startsAt']).executeTakeFirst(),
      trx
        .selectFrom('pointsRewards as r')
        .leftJoin('products as p', 'p.id', 'r.productId')
        .leftJoin('stores as s', 's.id', 'p.storeId')
        .select(['r.id', 'r.kind', 'r.points', 'r.discountCents', 'r.productId', 'r.isActive', 'p.name as productName', 'p.isAvailable', 'p.showInCatalog', 's.name as storeName'])
        .orderBy('r.points')
        .orderBy('r.createdAt')
        .execute(),
    ]);
    return {
      program: program ?? null,
      rewards: rewards.map(({ isAvailable, showInCatalog, ...r }) => ({ ...r, label: rewardLabel(r), hidden: r.kind === 'product' && !(isAvailable && showInCatalog) })),
    };
  }

  save(user: AuthUser, dto: SaveProgramDto) {
    this.assertAllStores(user);
    const values = { isActive: dto.isActive, pointsPerReal: dto.pointsPerReal, welcomePoints: dto.welcomePoints, validDays: dto.validDays ?? null, countStoreOrders: dto.countStoreOrders };
    return this.database.withTenant(user, async (trx) => {
      const before = await trx.selectFrom('pointsPrograms').select('isActive').forUpdate().executeTakeFirst();
      await trx
        .insertInto('pointsPrograms')
        .values({ tenantId: user.tenantId, ...values })
        // religado: contam os pedidos feitos a partir de agora
        .onConflict((oc) => oc.column('tenantId').doUpdateSet({ ...values, ...(dto.isActive && !before?.isActive ? { startsAt: new Date() } : {}) }))
        .execute();
      // pontos ou selos: os dois juntos dariam dois prêmios pelo mesmo pedido
      if (dto.isActive) await trx.updateTable('loyaltyPrograms').set({ isActive: false }).where('isActive', '=', true).execute();
      return this.read(trx);
    });
  }

  saveReward(user: AuthUser, dto: RewardDto, id?: string) {
    this.assertAllStores(user);
    if (dto.kind === 'discount' && !dto.discountCents) throw new BadRequestException('Informe o valor do desconto');
    if (dto.kind === 'product' && !dto.productId) throw new BadRequestException('Escolha o produto do prêmio');
    return this.database.withTenant(user, async (trx) => {
      if (dto.kind === 'product') {
        const p = await trx
          .selectFrom('products as p')
          .innerJoin('categories as c', 'c.id', 'p.categoryId')
          .select(['p.soldByWeight', 'p.openPrice', 'c.kind', 'p.priceCents', 'p.promoPriceCents'])
          .where('p.id', '=', dto.productId!)
          .executeTakeFirst();
        if (!p) throw new BadRequestException('Produto não encontrado');
        if (p.kind === 'pizza' || p.soldByWeight || p.openPrice || !(p.promoPriceCents ?? p.priceCents)) {
          throw new BadRequestException('Este produto não tem preço único (pizza, por peso ou valor na hora). Use um prêmio em desconto.');
        }
      }
      const values = {
        kind: dto.kind,
        points: dto.points,
        discountCents: dto.kind === 'product' ? null : (dto.discountCents ?? null),
        productId: dto.kind === 'product' ? dto.productId! : null,
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      };
      if (id) {
        const r = await trx.updateTable('pointsRewards').set(values).where('id', '=', id).executeTakeFirst();
        if (!r.numUpdatedRows) throw new NotFoundException('Prêmio não encontrado');
      } else {
        const { n } = await trx.selectFrom('pointsRewards').select(sql<number>`count(*)::int`.as('n')).executeTakeFirstOrThrow();
        if (n >= 50) throw new BadRequestException('O limite é de 50 prêmios');
        await trx.insertInto('pointsRewards').values({ ...values, tenantId: user.tenantId }).execute();
      }
      return this.read(trx);
    });
  }

  /** Os pedidos que já usaram o prêmio guardam o nome dele. */
  removeReward(user: AuthUser, id: string) {
    this.assertAllStores(user);
    return this.database.withTenant(user, async (trx) => {
      const r = await trx.deleteFrom('pointsRewards').where('id', '=', id).executeTakeFirst();
      if (!r.numDeletedRows) throw new NotFoundException('Prêmio não encontrado');
      return this.read(trx);
    });
  }

  /** Números do período: pontos dados e trocados, descontos, prêmios mais usados e quem tem mais pontos. */
  overview(user: AuthUser, days: (typeof PERIODS)[number] = '30') {
    const since = (column: string) => (days === 'all' ? sql<boolean>`true` : sql<boolean>`${sql.ref(column)} >= now() - make_interval(days => ${Number(days)}::int)`);
    return this.database.withTenant(user, async (trx) => {
      const redeemed = trx.selectFrom('orders').where('pointsUsed', '>', 0).where('discountCents', '>', 0).where('status', '<>', 'cancelled').where(since('placedAt'));
      const [sums, used, top, customers] = await Promise.all([
        trx
          .selectFrom('pointsEntries')
          .select(sql<number>`coalesce(sum(points) FILTER (WHERE kind IN ('earn', 'welcome') OR (kind = 'adjust' AND points > 0)), 0)::int`.as('given'))
          .where(since('createdAt'))
          .executeTakeFirstOrThrow(),
        redeemed
          .select([sql<number>`count(*)::int`.as('redemptions'), sql<number>`coalesce(sum(points_used), 0)::int`.as('redeemed'), sql<number>`coalesce(sum(discount_cents), 0)::int`.as('discountCents')])
          .executeTakeFirstOrThrow(),
        redeemed
          .select(['pointsReward as label', sql<number>`count(*)::int`.as('count'), sql<number>`sum(discount_cents)::int`.as('discountCents')])
          .groupBy('pointsReward')
          .orderBy(sql`count(*)`, 'desc')
          .limit(5)
          .execute(),
        sql<{ id: string; name: string; phone: string | null; balance: number }>`
          SELECT c.id, c.name, c.phone, b.balance
            FROM customers c
            JOIN (SELECT DISTINCT customer_id FROM points_entries) e ON e.customer_id = c.id
            CROSS JOIN LATERAL (SELECT points_balance(c.id) AS balance) b
           WHERE b.balance > 0
           ORDER BY b.balance DESC, c.name
           LIMIT 10`.execute(trx),
      ]);
      return { ...sums, ...used, top, customers: customers.rows };
    });
  }

  /** Saldo e extrato de um cliente. */
  customer(user: AuthUser, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const program = await trx.selectFrom('pointsPrograms').select('isActive').executeTakeFirst();
      const [balance, entries] = await Promise.all([
        pointsBalance(trx, id),
        trx
          .selectFrom('pointsEntries as e')
          .leftJoin('orders as o', 'o.id', 'e.orderId')
          .leftJoin('users as u', 'u.id', 'e.createdBy')
          .select(['e.id', 'e.kind', 'e.points', 'e.reason', 'e.createdAt', 'o.number as orderNumber', 'u.name as createdByName'])
          .where('e.customerId', '=', id)
          .orderBy('e.createdAt', 'desc')
          .orderBy('e.id')
          .limit(30)
          .execute(),
      ]);
      return { isActive: !!program?.isActive, balance, entries };
    });
  }

  async adjust(user: AuthUser, id: string, dto: AdjustDto) {
    await this.database.withTenant(user, async (trx) => {
      const c = await trx.selectFrom('customers').select('id').where('id', '=', id).executeTakeFirst();
      if (!c) throw new NotFoundException('Cliente não encontrado');
      const on = await trx.selectFrom('pointsPrograms').select('tenantId').where('isActive', '=', true).executeTakeFirst();
      if (!on) throw new BadRequestException('Ligue o programa de pontos em Cupons e fidelidade');
      await sql`SELECT pg_advisory_xact_lock(hashtext(${`points:${id}`}))`.execute(trx);
      await sql`SELECT points_expire(${user.tenantId}::uuid, ${id}::uuid)`.execute(trx);
      const balance = await pointsBalance(trx, id);
      if (balance + dto.points < 0) throw new BadRequestException(`O cliente tem ${balance} pontos: não dá para tirar ${-dto.points}`);
      await trx
        .insertInto('pointsEntries')
        .values({ tenantId: user.tenantId, customerId: id, kind: 'adjust', points: dto.points, reason: dto.reason.trim(), createdBy: user.userId })
        .execute();
    });
    return this.customer(user, id);
  }

  private assertAllStores(user: AuthUser) {
    // vale para a marca inteira: quem cuida só de algumas lojas não altera
    if (isStoreRestricted(user)) throw new ForbiddenException('O programa de pontos vale para todas as lojas: só quem acessa todas pode alterar');
  }
}

@Controller()
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager')
export class PointsController {
  constructor(private readonly points: PointsService) {}

  @Get('points')
  get(@CurrentUser() user: AuthUser) {
    return this.points.get(user);
  }

  @Put('points')
  save(@CurrentUser() user: AuthUser, @Body() dto: SaveProgramDto) {
    return this.points.save(user, dto);
  }

  @Get('points/overview')
  overview(@CurrentUser() user: AuthUser, @Query() q: OverviewDto) {
    return this.points.overview(user, q.days);
  }

  @Post('points/rewards')
  addReward(@CurrentUser() user: AuthUser, @Body() dto: RewardDto) {
    return this.points.saveReward(user, dto);
  }

  @Patch('points/rewards/:id')
  editReward(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: RewardDto) {
    return this.points.saveReward(user, dto, id);
  }

  @Delete('points/rewards/:id')
  removeReward(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.points.removeReward(user, id);
  }

  @Get('customers/:id/points')
  customer(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.points.customer(user, id);
  }

  @Post('customers/:id/points')
  @HttpCode(200)
  adjust(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: AdjustDto) {
    return this.points.adjust(user, id, dto);
  }
}

@Module({ controllers: [PointsController], providers: [PointsService] })
export class PointsModule {}
