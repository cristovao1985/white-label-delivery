import { Body, Controller, Delete, Get, MessageEvent, Module, Param, ParseUUIDPipe, Post, Put, Query, Sse, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { from, interval, map, merge, Observable, switchMap } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles, ForKitchen } from '../common/auth-user';
import { isCounter } from './counter-role';
import type { OrderStatus } from '../db/types';
import { AddItemsDto, CorrectOrderDto, ManualOrderDto, OpenTableDto, ReopenOrderDto } from './manual-order.dto';
import { PaperTabsController, PaperTabsService } from './paper-tabs';
import { OrderEventsService } from './order-events.service';
import { OrdersService, RECEIVE_METHODS } from './orders.service';
import { KITCHEN_STATIONS, KitchenService, type KitchenStation } from './kitchen.service';
import { AutoFinishService } from './auto-finish.service';
import { CatalogModule } from '../catalog/catalog.module';
import { DeviceGuard, KdsDeviceController, KioskController, KitchenDevicesController, KitchenDevicesService } from './kitchen-devices';
import { KioskReadyController, TvController, TvDeviceController, TvService } from './tv';
import { TvVideoService } from './tv-video';

class SetStatusDto {
  @IsIn(['placed', 'preparing', 'dispatch', 'completed', 'cancelled']) status: OrderStatus;
  @IsOptional() @IsString() @MaxLength(300) reason?: string;
}

class PaymentPartDto {
  @IsIn(RECEIVE_METHODS) method: (typeof RECEIVE_METHODS)[number];
  @IsInt() @Min(1) @Max(100_000_000) cents: number;
}

class AddPartDto extends PaymentPartDto {
  /** quem pagou (opcional) */
  @IsOptional() @IsString() @MaxLength(40) name?: string;
}

class SetPaidDto {
  @IsBoolean() isPaid: boolean;
  /** forma de pagamento escolhida na hora de receber (pedido sem forma ou troca) */
  @IsOptional() @IsIn(RECEIVE_METHODS) paymentMethod?: (typeof RECEIVE_METHODS)[number];
  /** pago em mais de uma forma */
  @IsOptional() @IsArray() @ArrayMinSize(2) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => PaymentPartDto) payments?: PaymentPartDto[];
}

class ChangeTableDto {
  @IsString() @MaxLength(20) tableLabel: string;
}

class RequestBillDto {
  @IsBoolean() requested: boolean;
}

class SetPeopleDto {
  /** null apaga */
  @ValidateIf((d: SetPeopleDto) => d.people !== null) @IsInt() @Min(1) @Max(99) people: number | null;
}

class PutOnTabDto {
  /** quem vai pagar: cadastro ou entregador escolhido na lista; senão, pelo nome */
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() courierId?: string;
  @IsString() @MaxLength(80) name: string;
}

class KitchenMarkDto {
  @IsIn([...KITCHEN_STATIONS, 'all']) station: KitchenStation | 'all';
  @IsBoolean() done: boolean;
}

const Uuid = new ParseUUIDPipe();

@Controller()
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly events: OrderEventsService,
    private readonly kitchen: KitchenService,
  ) {}

  /** Monitor da cozinha: pedidos em preparo com a tela de cada item, mais os prontos há pouco. */
  @Get('stores/:storeId/kitchen')
  @ForKitchen()
  kitchenList(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.kitchen.list(user, storeId);
  }

  /** Monitor da cozinha: marca (ou desfaz) a parte de uma tela como pronta. */
  @Put('orders/:id/kitchen')
  @ForKitchen()
  kitchenMark(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: KitchenMarkDto) {
    return this.kitchen.mark(user, id, dto.station, dto.done);
  }

  @Get('stores/:storeId/orders/board')
  @ForKitchen()
  board(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query('recentHours') recentHours?: string) {
    const hours = Math.min(Math.max(Number(recentHours) || 12, 1), 72);
    return this.orders.board(user, storeId, hours);
  }

  /**
   * Tempo real (Server-Sent Events). O painel abre com fetch + header Authorization
   * e recebe um evento a cada pedido criado/alterado, mais um "ping" a cada 25 s.
   */
  @Sse('stores/:storeId/orders/stream')
  @ForKitchen()
  stream(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string): Observable<MessageEvent> {
    return from(this.orders.assertStoreAccess(user, storeId)).pipe(
      switchMap(() =>
        merge(
          this.events.forStore(user.tenantId, storeId).pipe(
            map(({ tenantId: _t, storeId: _s, ...e }) => ({ type: 'order', data: e }) as MessageEvent),
          ),
          interval(25_000).pipe(map(() => ({ type: 'ping', data: { t: Date.now() } }) as MessageEvent)),
        ),
      ),
    );
  }

  /** Novo pedido lançado pelo gestor/atendente */
  @Post('stores/:storeId/orders')
  @Roles('owner', 'manager', 'attendant', 'counter')
  create(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: ManualOrderDto) {
    return this.orders.createManual(user, storeId, dto);
  }

  /** O cliente sentou: abre a mesa sem itens */
  @Post('stores/:storeId/tables/open')
  @Roles('owner', 'manager', 'attendant', 'counter')
  openTable(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: OpenTableDto) {
    return this.orders.openTable(user, storeId, dto);
  }

  /** Mesa aberta sem nenhum item volta a ficar livre */
  @Post('orders/:id/free-table')
  @Roles('owner', 'manager', 'attendant', 'counter')
  freeTable(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.orders.freeTable(user, id);
  }

  /** Novo pedido: busca o cliente pelo WhatsApp (nome, pedidos feitos, últimos endereços) */
  @Get('stores/:storeId/customers/lookup')
  @Roles('owner', 'manager', 'attendant', 'counter')
  customerLookup(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query('phone') phone = '') {
    return this.orders.customerLookup(user, storeId, String(phone).slice(0, 30));
  }

  /** Novo pedido: busca clientes que já pediram na loja pelo nome */
  @Get('stores/:storeId/customers/search')
  @Roles('owner', 'manager', 'attendant', 'counter')
  async customerSearch(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Query('name') name = '') {
    const people = await this.orders.customerSearch(user, storeId, String(name).slice(0, 60));
    // quanto a pessoa deve é assunto do caixa
    return isCounter(user) ? people.map((p) => ({ ...p, openCents: 0 })) : people;
  }

  /** Alterar itens, entrega, pagamento (pedido em andamento) */
  @Put('orders/:id')
  @Roles('owner', 'manager', 'attendant', 'counter')
  update(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: ManualOrderDto) {
    return this.orders.updateOrder(user, id, dto);
  }

  /** Somar itens numa conta do salão, sem mexer no que já estava (dois garçons podem lançar ao mesmo tempo) */
  @Post('orders/:id/items')
  @Roles('owner', 'manager', 'attendant', 'counter')
  addItems(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: AddItemsDto) {
    return this.orders.addItems(user, id, dto);
  }

  /** Corrigir pedido concluído sem tirar de concluído (o cliente não é avisado e a cozinha não vê) */
  @Put('orders/:id/correct')
  @Roles('owner', 'manager')
  correct(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: CorrectOrderDto) {
    return this.orders.correct(user, id, dto);
  }

  /** Concluído ou cancelado volta para o quadro */
  @Post('orders/:id/reopen')
  @Roles('owner', 'manager')
  reopen(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: ReopenOrderDto) {
    return this.orders.reopen(user, id, dto.reason);
  }

  @Get('orders/:id')
  @ForKitchen()
  get(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.orders.get(user, id);
  }

  @Put('orders/:id/status')
  @Roles('owner', 'manager', 'attendant', 'counter')
  setStatus(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SetStatusDto) {
    return this.orders.setStatus(user, id, dto.status, dto.reason);
  }

  /** O plugin do WhatsApp vai avisar que o pedido foi concluído: já pede a avaliação junto? Uma vez por pedido. */
  @Post('orders/:id/review-ask')
  @Roles('owner', 'manager', 'attendant', 'counter')
  askReview(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.orders.askReview(user, id);
  }

  @Put('orders/:id/paid')
  setPaid(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SetPaidDto) {
    return this.orders.setPaid(user, id, dto.isPaid, dto.paymentMethod, dto.payments);
  }

  /** Uma pessoa da mesa pagou a sua parte: a conta continua aberta para os outros */
  @Post('orders/:id/payments')
  addPart(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: AddPartDto) {
    return this.orders.addPart(user, id, dto);
  }

  @Delete('orders/:id/payments/:partId')
  removePart(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Param('partId') partId: string) {
    return this.orders.removePart(user, id, partId);
  }

  /** O cliente mudou de lugar: a conta inteira vai para outra mesa/comanda */
  @Put('orders/:id/table')
  @Roles('owner', 'manager', 'attendant', 'counter')
  changeTable(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: ChangeTableDto) {
    return this.orders.changeTable(user, id, dto.tableLabel);
  }

  /** Pessoas na mesa */
  @Put('orders/:id/people')
  @Roles('owner', 'manager', 'attendant', 'counter')
  setPeople(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SetPeopleDto) {
    return this.orders.setPeople(user, id, dto.people);
  }

  /** O cliente pediu a conta (ou desistiu): o caixa vê a mesa em destaque */
  @Put('orders/:id/bill')
  @Roles('owner', 'manager', 'attendant', 'counter')
  requestBill(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: RequestBillDto) {
    return this.orders.requestBill(user, id, dto.requested);
  }

  @Put('orders/:id/tab')
  putOnTab(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: PutOnTabDto) {
    return this.orders.putOnTab(user, id, dto);
  }
}

@Module({
  imports: [CatalogModule],
  controllers: [OrdersController, KdsDeviceController, KioskController, KioskReadyController, KitchenDevicesController, PaperTabsController, TvController, TvDeviceController],
  providers: [OrdersService, OrderEventsService, KitchenService, KitchenDevicesService, DeviceGuard, PaperTabsService, AutoFinishService, TvService, TvVideoService], exports: [OrdersService, OrderEventsService] })
export class OrdersModule {}
