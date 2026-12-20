import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { CreateWaiterDto, UpdateWaiterDto, WaiterPaymentDto, WaiterPeriodDto } from './waiters.dto';
import { WaitersService } from './waiters.service';

const Uuid = new ParseUUIDPipe();

/**
 * Garçons (loja que usa garçons).
 *   Lista: quem lança pedido (para escolher o garçom da mesa).
 *   Cadastro, acerto e pagamento: gerente e dono.
 */
@Controller('stores/:storeId/waiters')
@UseGuards(JwtAuthGuard)
export class WaitersController {
  constructor(private readonly waiters: WaitersService) {}

  @Get()
  @Roles('owner', 'manager', 'attendant', 'counter')
  list(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query('all') all?: string) {
    return this.waiters.list(user, storeId, all === '1');
  }

  @Post()
  @Roles('owner', 'manager')
  create(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: CreateWaiterDto) {
    return this.waiters.create(user, storeId, dto);
  }

  @Get('report')
  @Roles('owner', 'manager')
  report(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query() q: WaiterPeriodDto) {
    return this.waiters.report(user, storeId, q.from.slice(0, 10), q.to.slice(0, 10));
  }

  @Patch(':id')
  @Roles('owner', 'manager')
  update(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string, @Body() dto: UpdateWaiterDto) {
    return this.waiters.update(user, storeId, id, dto);
  }

  @Post(':id/payments')
  @Roles('owner', 'manager')
  pay(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string, @Body() dto: WaiterPaymentDto) {
    return this.waiters.pay(user, storeId, id, dto);
  }
}

@Module({ controllers: [WaitersController], providers: [WaitersService] })
export class WaitersModule {}
