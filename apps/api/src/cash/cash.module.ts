import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { CashMovementDto, CashPeriodDto, CloseCashDto, OpenCashDto } from './cash.dto';
import { CashService } from './cash.service';

const Uuid = new ParseUUIDPipe();

/**
 * Caixa da loja.
 *   Atendente, gerente e dono: abrem o caixa e lançam sangria/reforço.
 *   Gerente e dono: veem os totais, apagam lançamento errado, fecham e consultam caixas por período.
 */
@Controller('stores/:storeId/cash')
@UseGuards(JwtAuthGuard)
export class CashController {
  constructor(private readonly cash: CashService) {}

  @Get('current')
  @Roles('owner', 'manager', 'attendant')
  current(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.cash.current(user, storeId);
  }

  @Post('open')
  @Roles('owner', 'manager', 'attendant')
  open(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: OpenCashDto) {
    return this.cash.open(user, storeId, dto);
  }

  @Post('movements')
  @Roles('owner', 'manager', 'attendant')
  addMovement(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: CashMovementDto) {
    return this.cash.addMovement(user, storeId, dto);
  }

  @Delete('movements/:id')
  @Roles('owner', 'manager')
  removeMovement(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string) {
    return this.cash.removeMovement(user, storeId, id);
  }

  @Post('close')
  @Roles('owner', 'manager')
  close(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: CloseCashDto) {
    return this.cash.close(user, storeId, dto);
  }

  @Get('registers')
  @Roles('owner', 'manager')
  list(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: CashPeriodDto) {
    return this.cash.list(user, storeId, q.from.slice(0, 10), q.to.slice(0, 10));
  }

  @Get('registers/:id')
  @Roles('owner', 'manager')
  detail(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string) {
    return this.cash.detail(user, storeId, id);
  }
}

@Module({ controllers: [CashController], providers: [CashService] })
export class CashModule {}
