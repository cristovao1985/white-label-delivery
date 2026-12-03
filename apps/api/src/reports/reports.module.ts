import { Controller, Get, Module, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { IsISO8601, IsOptional } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { ReportsService } from './reports.service';

class SalesQueryDto {
  @IsOptional() @IsISO8601({ strict: true }) from?: string; // YYYY-MM-DD
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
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

  @Get('reviews')
  reviews(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: SalesQueryDto) {
    return this.reports.reviews(user, storeId, q.from?.slice(0, 10), q.to?.slice(0, 10));
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
