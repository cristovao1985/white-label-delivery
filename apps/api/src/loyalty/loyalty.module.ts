import { Body, Controller, ForbiddenException, Get, Injectable, Module, Put, UseGuards } from '@nestjs/common';
import { IsBoolean, IsInt, Max, Min } from 'class-validator';
import { sql } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { isStoreRestricted } from '../common/store-scope';
import { DatabaseService, Trx } from '../db/database.service';

/**
 * Cartão fidelidade da marca: a cada N pedidos concluídos, R$ X de desconto no próximo.
 * Os selos são contados pelos pedidos do telefone, em todas as lojas da marca.
 */
export interface LoyaltyProgram {
  ordersRequired: number;
  rewardCents: number;
  minOrderCents: number;
  startsAt: Date;
}

/** Programa ativo da marca (null = a loja não usa). Precisa estar dentro do contexto do tenant. */
export function activeProgram(trx: Trx) {
  return trx
    .selectFrom('loyaltyPrograms')
    .select(['ordersRequired', 'rewardCents', 'minOrderCents', 'startsAt'])
    .where('isActive', '=', true)
    .executeTakeFirst()
    .then((p) => p ?? null);
}

/** Selos do cliente: quantos pedidos contam para o próximo prêmio e quantos prêmios estão disponíveis. */
export async function loyaltyStatus(trx: Trx, program: LoyaltyProgram, phone: string) {
  const { stamps, used } = await sql<{ stamps: number; used: number }>`
    SELECT count(*) FILTER (WHERE status = 'completed' AND subtotal_cents >= ${program.minOrderCents} AND placed_at >= ${program.startsAt})::int AS stamps,
           count(*) FILTER (WHERE loyalty_reward AND status <> 'cancelled')::int AS used
      FROM orders
     WHERE customer_phone = ${phone}`
    .execute(trx)
    .then((r) => r.rows[0]);
  const earned = Math.floor(stamps / program.ordersRequired);
  return {
    ordersRequired: program.ordersRequired,
    rewardCents: program.rewardCents,
    minOrderCents: program.minOrderCents,
    /** pedidos já contados para o próximo prêmio (0 a N-1) */
    stamps: stamps % program.ordersRequired,
    /** prêmios ganhos e ainda não usados */
    available: Math.max(0, earned - used),
  };
}

class SaveLoyaltyDto {
  @IsBoolean() isActive: boolean;
  @IsInt() @Min(2) @Max(50) ordersRequired: number;
  @IsInt() @Min(100) @Max(100_000_00) rewardCents: number;
  @IsInt() @Min(0) @Max(100_000_00) minOrderCents: number;
}

@Injectable()
export class LoyaltyService {
  constructor(private readonly database: DatabaseService) {}

  get(user: AuthUser) {
    return this.database.withTenant(user, async (trx) => {
      const program = await trx
        .selectFrom('loyaltyPrograms')
        .select(['isActive', 'ordersRequired', 'rewardCents', 'minOrderCents', 'startsAt'])
        .executeTakeFirst();
      if (!program) return { program: null, rewardsUsed: 0, discountCents: 0 };
      const stats = await trx
        .selectFrom('orders')
        .select([sql<number>`count(*)::int`.as('rewardsUsed'), sql<number>`coalesce(sum(discount_cents), 0)::int`.as('discountCents')])
        .where('loyaltyReward', '=', true)
        .where('status', '<>', 'cancelled')
        .executeTakeFirstOrThrow();
      return { program, ...stats };
    });
  }

  async save(user: AuthUser, dto: SaveLoyaltyDto) {
    // vale para a marca inteira: quem cuida só de algumas lojas não altera
    if (isStoreRestricted(user)) throw new ForbiddenException('O cartão fidelidade vale para todas as lojas: só quem acessa todas pode alterar');
    const values = { isActive: dto.isActive, ordersRequired: dto.ordersRequired, rewardCents: dto.rewardCents, minOrderCents: dto.minOrderCents };
    await this.database.withTenant(user, async (trx) => {
      await trx
        .insertInto('loyaltyPrograms')
        .values({ tenantId: user.tenantId, ...values })
        .onConflict((oc) => oc.column('tenantId').doUpdateSet(values))
        .execute();
      // selos ou pontos: os dois juntos dariam dois prêmios pelo mesmo pedido
      if (dto.isActive) await trx.updateTable('pointsPrograms').set({ isActive: false }).where('isActive', '=', true).execute();
    });
    return this.get(user);
  }
}

@Controller('loyalty')
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager')
export class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.loyalty.get(user);
  }

  @Put()
  save(@CurrentUser() user: AuthUser, @Body() dto: SaveLoyaltyDto) {
    return this.loyalty.save(user, dto);
  }
}

@Module({ controllers: [LoyaltyController], providers: [LoyaltyService] })
export class LoyaltyModule {}
