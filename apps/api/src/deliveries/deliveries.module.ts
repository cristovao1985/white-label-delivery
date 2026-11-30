import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { CreateCourierDto, DispatchDto, ReportQueryDto, UpdateCourierDto } from './deliveries.dto';
import { DeliveriesService } from './deliveries.service';

const Uuid = new ParseUUIDPipe();

@Controller()
@UseGuards(JwtAuthGuard)
export class DeliveriesController {
  constructor(private readonly deliveries: DeliveriesService) {}

  // entregadores
  @Get('couriers')
  list(@CurrentUser() user: AuthUser) {
    return this.deliveries.listCouriers(user);
  }

  @Post('couriers')
  @Roles('owner', 'manager')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCourierDto) {
    return this.deliveries.createCourier(user, dto);
  }

  @Patch('couriers/:id')
  @Roles('owner', 'manager')
  update(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: UpdateCourierDto) {
    return this.deliveries.updateCourier(user, id, dto);
  }

  // operação
  @Get('stores/:storeId/couriers/now')
  now(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.deliveries.now(user, storeId);
  }

  @Post('stores/:storeId/deliveries')
  @Roles('owner', 'manager', 'attendant')
  dispatch(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: DispatchDto) {
    return this.deliveries.dispatch(user, storeId, dto);
  }

  @Delete('orders/:id/delivery')
  @Roles('owner', 'manager', 'attendant')
  @HttpCode(204)
  unassign(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.deliveries.unassign(user, id);
  }

  // acerto
  @Get('couriers/report')
  @Roles('owner', 'manager')
  report(@CurrentUser() user: AuthUser, @Query() q: ReportQueryDto) {
    return this.deliveries.report(user, q);
  }
}

@Module({ controllers: [DeliveriesController], providers: [DeliveriesService] })
export class DeliveriesModule {}
