import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { sql } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import { assertOwnStores, defaultOwnStores } from '../common/store-scope';
import { describeCoupon } from './coupon-rules';
import { CreateCouponDto, UpdateCouponDto } from './coupons.dto';

const COLUMNS = [
  'id',
  'code',
  'description',
  'type',
  'value',
  'maxDiscountCents',
  'minOrderCents',
  'startsAt',
  'endsAt',
  'usageLimit',
  'perCustomerLimit',
  'firstOrderOnly',
  'storeIds',
  'isPublic',
  'isActive',
  'createdAt',
] as const;

@Injectable()
export class CouponsService {
  constructor(private readonly database: DatabaseService) {}

  /** Cupons com os números de uso (pedidos não cancelados). */
  list(user: AuthUser) {
    return this.database.withTenant(user, async (trx) => {
      const coupons = await trx.selectFrom('coupons').select(COLUMNS).orderBy('createdAt', 'desc').execute();
      const stats = await trx
        .selectFrom('orders as o')
        .select([
          'o.couponId',
          sql<number>`count(*)::int`.as('uses'),
          sql<number>`coalesce(sum(o.discount_cents), 0)::int`.as('discountCents'),
          sql<number>`coalesce(sum(o.total_cents), 0)::int`.as('revenueCents'),
          sql<number>`count(DISTINCT o.customer_phone)::int`.as('customers'),
        ])
        .where('o.couponId', 'is not', null)
        .where('o.status', '<>', 'cancelled')
        .groupBy('o.couponId')
        .execute();
      const by = new Map(stats.map((s) => [s.couponId, s]));
      return coupons.map((c) => {
        const s = by.get(c.id);
        return { ...c, summary: describeCoupon(c), uses: s?.uses ?? 0, discountCents: s?.discountCents ?? 0, revenueCents: s?.revenueCents ?? 0, customers: s?.customers ?? 0 };
      });
    });
  }

  private validate(dto: Partial<CreateCouponDto>, current?: { type: string; value: number }) {
    const type = dto.type ?? current?.type;
    const value = dto.value ?? current?.value ?? 0;
    if (type === 'percent' && (value < 1 || value > 100)) throw new BadRequestException('Percentual entre 1 e 100');
    if (type === 'fixed' && value < 1) throw new BadRequestException('Informe o valor do desconto');
    if (dto.startsAt && dto.endsAt && new Date(dto.endsAt) <= new Date(dto.startsAt)) throw new BadRequestException('O fim precisa ser depois do início');
  }

  private async checkStores(trx: Trx, storeIds?: string[] | null) {
    if (!storeIds?.length) return null;
    const found = await trx.selectFrom('stores').select('id').where('id', 'in', storeIds).execute();
    if (found.length !== new Set(storeIds).size) throw new BadRequestException('Loja inválida no cupom');
    return [...new Set(storeIds)];
  }

  private values(dto: Partial<CreateCouponDto>) {
    const v: Record<string, unknown> = { ...dto };
    if (dto.type === 'free_delivery') v.value = 0;
    if (dto.type && dto.type !== 'percent') v.maxDiscountCents = null;
    if ('description' in dto) v.description = dto.description?.trim() || null;
    if ('startsAt' in dto) v.startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    if ('endsAt' in dto) v.endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    return v;
  }

  create(user: AuthUser, dto: CreateCouponDto) {
    this.validate(dto);
    const wanted = defaultOwnStores(user, dto.storeIds);
    assertOwnStores(user, wanted, 'cupom');
    return this.database.withTenant(user, async (trx) => {
      const storeIds = await this.checkStores(trx, wanted);
      try {
        return await trx
          .insertInto('coupons')
          .values({ ...(this.values(dto) as object), code: dto.code, type: dto.type, value: dto.type === 'free_delivery' ? 0 : dto.value, storeIds, tenantId: user.tenantId } as never)
          .returning(COLUMNS)
          .executeTakeFirstOrThrow();
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new ConflictException('Já existe um cupom com este código');
        throw e;
      }
    });
  }

  update(user: AuthUser, id: string, dto: UpdateCouponDto) {
    return this.database.withTenant(user, async (trx) => {
      const current = await trx.selectFrom('coupons').select(['type', 'value', 'storeIds']).where('id', '=', id).executeTakeFirst();
      if (!current) throw new NotFoundException('Cupom não encontrado');
      assertOwnStores(user, current.storeIds, 'cupom');
      if ('storeIds' in dto) assertOwnStores(user, dto.storeIds, 'cupom');
      this.validate(dto, current);
      const v = this.values(dto);
      if ('storeIds' in dto) v.storeIds = await this.checkStores(trx, dto.storeIds);
      try {
        return await trx.updateTable('coupons').set(v as never).where('id', '=', id).returning(COLUMNS).executeTakeFirstOrThrow();
      } catch (e) {
        if ((e as { code?: string }).code === '23505') throw new ConflictException('Já existe um cupom com este código');
        throw e;
      }
    });
  }

  /** Cupom já usado não é apagado (some do histórico): desative-o. */
  remove(user: AuthUser, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const current = await trx.selectFrom('coupons').select('storeIds').where('id', '=', id).executeTakeFirst();
      if (!current) throw new NotFoundException('Cupom não encontrado');
      assertOwnStores(user, current.storeIds, 'cupom');
      const used =await trx.selectFrom('orders').select('id').where('couponId', '=', id).limit(1).executeTakeFirst();
      if (used) throw new ConflictException('Este cupom já foi usado em pedidos. Desative-o em vez de excluir.');
      const r = await trx.deleteFrom('coupons').where('id', '=', id).executeTakeFirst();
      if (!r.numDeletedRows) throw new NotFoundException('Cupom não encontrado');
    });
  }
}

const Uuid = new ParseUUIDPipe();

@Controller('coupons')
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.coupons.list(user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCouponDto) {
    return this.coupons.create(user, dto);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: UpdateCouponDto) {
    return this.coupons.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.coupons.remove(user, id);
  }
}

@Module({ controllers: [CouponsController], providers: [CouponsService] })
export class CouponsModule {}
