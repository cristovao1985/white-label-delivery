import { Controller, Get, Module, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { IsIn, IsISO8601, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { ReportsService, type OrdersFilter } from './reports.service';

class SalesQueryDto {
  @IsOptional() @IsISO8601({ strict: true }) from?: string; // YYYY-MM-DD
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
}

const CHANNELS = ['catalog', 'counter', 'phone', 'whatsapp', 'instagram', 'facebook', 'ifood', 'ninety_nine_food', 'quero', 'rappi', 'aiqfome', 'totem', 'other'];
const PAYMENTS = ['cash', 'pix', 'credit_card', 'debit_card', 'voucher', 'online', 'marketplace', 'tab', 'none'];
const MAX_EXPORT = 20_000;

class OrdersHistoryDto extends SalesQueryDto {
  @IsOptional() @IsString() @MaxLength(60) q?: string;
  @IsOptional() @IsIn(['open', 'placed', 'preparing', 'dispatch', 'completed', 'cancelled']) status?: string;
  @IsOptional() @IsIn(CHANNELS) channel?: string;
  @IsOptional() @IsIn(['delivery', 'pickup', 'dine_in']) type?: string;
  @IsOptional() @IsIn(PAYMENTS) payment?: string;
  @IsOptional() @IsIn(['1']) unpaid?: string;
  @IsOptional() @Matches(/^\d{1,6}$/) offset?: string;
}

const Uuid = new ParseUUIDPipe();

/** Faturamento só para dono e gerente. */
@Controller('stores/:storeId/reports')
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('today')
  today(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.reports.today(user, storeId);
  }

  @Get('sales')
  sales(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: SalesQueryDto) {
    return this.reports.sales(user, storeId, q.from?.slice(0, 10), q.to?.slice(0, 10));
  }

  /** Vendas e comissão de cada pessoa da equipe */
  @Get('staff')
  staff(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: SalesQueryDto) {
    return this.reports.staff(user, storeId, q.from?.slice(0, 10), q.to?.slice(0, 10));
  }

  @Get('reviews')
  reviews(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: SalesQueryDto) {
    return this.reports.reviews(user, storeId, q.from?.slice(0, 10), q.to?.slice(0, 10));
  }
}

/** Histórico de pedidos: consulta para quem atende; planilha só para dono e gerente. */
@Controller('stores/:storeId/orders/history')
@UseGuards(JwtAuthGuard)
export class OrdersHistoryController {
  constructor(private readonly reports: ReportsService) {}

  private filter(q: OrdersHistoryDto) {
    return { ...q, from: q.from?.slice(0, 10), to: q.to?.slice(0, 10), unpaid: q.unpaid === '1' } as OrdersFilter;
  }

  @Get()
  @Roles('owner', 'manager', 'attendant')
  list(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: OrdersHistoryDto) {
    return this.reports.orders(user, storeId, this.filter(q), { limit: 50, offset: Number(q.offset ?? 0) });
  }

  @Get('export')
  @Roles('owner', 'manager')
  all(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: OrdersHistoryDto) {
    return this.reports.orders(user, storeId, this.filter(q), { limit: MAX_EXPORT, offset: 0 });
  }
}

@Module({ controllers: [ReportsController, OrdersHistoryController], providers: [ReportsService], exports: [ReportsService] })
export class ReportsModule {}
