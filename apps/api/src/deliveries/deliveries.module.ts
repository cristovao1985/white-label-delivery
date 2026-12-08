import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { AssignCourierDto, CreateCourierDto, CreatePaymentDto, DispatchDto, OrganizeRouteDto, ReportQueryDto, UpdateCourierDto } from './deliveries.dto';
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

  /** Define/troca o entregador; num pedido concluído, corrige quem entregou. */
  @Put('orders/:id/courier')
  @Roles('owner', 'manager', 'attendant')
  async assign(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: AssignCourierDto) {
    const r = await this.deliveries.assignCourier(user, id, dto.courierId);
    if (r.redirect === 'dispatch') return this.deliveries.dispatch(user, r.storeId, { courierId: dto.courierId ?? null, orderIds: [id] });
    return { ok: true };
  }

  /** "Saiu": inicia a rota pelo painel (quando o entregador não marca no celular). */
  @Post('deliveries/:id/start')
  @HttpCode(200)
  @Roles('owner', 'manager', 'attendant')
  start(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.deliveries.startRoute(user, id);
  }

  /** Nova ordem das entregas pendentes; junta as outras saídas abertas do entregador nesta rota. */
  @Put('deliveries/:id/stops')
  @Roles('owner', 'manager', 'attendant')
  organize(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: OrganizeRouteDto) {
    return this.deliveries.organizeRoute(user, id, dto);
  }

  @Delete('orders/:id/delivery')
  @Roles('owner', 'manager', 'attendant')
  @HttpCode(204)
  unassign(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.deliveries.unassign(user, id);
  }

  // acerto e pagamentos
  @Post('couriers/:id/payments')
  @Roles('owner', 'manager')
  pay(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: CreatePaymentDto) {
    return this.deliveries.createPayment(user, id, dto);
  }

  @Delete('courier-payments/:id')
  @Roles('owner', 'manager')
  @HttpCode(204)
  unpay(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.deliveries.deletePayment(user, id);
  }

  @Get('couriers/report')
  @Roles('owner', 'manager')
  report(@CurrentUser() user: AuthUser, @Query() q: ReportQueryDto) {
    return this.deliveries.report(user, q);
  }
}

@Module({ controllers: [DeliveriesController], providers: [DeliveriesService], exports: [DeliveriesService] })
export class DeliveriesModule {}
