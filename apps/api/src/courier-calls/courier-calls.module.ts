import { Body, Controller, Delete, HttpCode, Module, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsOptional, IsUUID } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { PushModule } from '../push/push.module';
import { CourierCallsService } from './courier-calls.service';

const Uuid = new ParseUUIDPipe();

class CallDto {
  /** vazio = o primeiro da fila */
  @IsOptional() @IsUUID() courierId?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsUUID('all', { each: true }) orderIds?: string[];
}

/** Painel: fila de entregadores na loja e chamada pelo app. */
@Controller()
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager', 'attendant')
export class CourierCallsController {
  constructor(private readonly calls: CourierCallsService) {}

  /** Marca a chegada do entregador na loja (entra no fim da fila). */
  @Post('stores/:storeId/courier-queue/:courierId')
  @HttpCode(200)
  arrive(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('courierId', Uuid) courierId: string) {
    return this.calls.arriveByStore(user, storeId, courierId);
  }

  @Delete('stores/:storeId/courier-queue/:courierId')
  leave(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('courierId', Uuid) courierId: string) {
    return this.calls.leaveByStore(user, storeId, courierId);
  }

  @Post('stores/:storeId/courier-calls')
  call(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: CallDto) {
    return this.calls.call(user, storeId, dto);
  }

  @Post('courier-calls/:id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.calls.cancel(user, id);
  }
}

@Module({ imports: [PushModule], controllers: [CourierCallsController], providers: [CourierCallsService], exports: [CourierCallsService] })
export class CourierCallsModule {}
