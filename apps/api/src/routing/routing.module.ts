import { Body, Controller, Get, HttpCode, Ip, Module, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsLatitude, IsLongitude, IsUUID } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { limiter } from '../common/rate-limit';
import { OrdersModule } from '../orders/orders.module';
import { GeocoderService } from './geocoder.service';
import { RoutingService } from './routing.service';

const Uuid = new ParseUUIDPipe();
const publicLimit = limiter(120, 10 * 60 * 1000);

class RoutePlanDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @IsUUID('all', { each: true }) orderIds: string[];
}

class LocationDto {
  @IsLatitude() latitude: number;
  @IsLongitude() longitude: number;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class RoutingController {
  constructor(private readonly routing: RoutingService) {}

  /** Ordem mais curta para as entregas escolhidas (localiza os endereços que faltam). */
  @Post('stores/:storeId/route-plan')
  @HttpCode(200)
  @Roles('owner', 'manager', 'attendant')
  plan(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: RoutePlanDto) {
    return this.routing.plan(user, storeId, dto.orderIds);
  }

  @Put('orders/:id/location')
  @Roles('owner', 'manager', 'attendant')
  setLocation(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: LocationDto) {
    return this.routing.setLocation(user, id, { lat: dto.latitude, lng: dto.longitude });
  }

  /** Token do QR da comanda. */
  @Get('orders/:id/delivery-link')
  deliveryLink(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.routing.deliveryLink(user, id);
  }

  /** Token da página da rota (para mandar ao entregador). */
  @Get('deliveries/:id/link')
  routeLink(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.routing.routeLink(user, id);
  }
}

/** Páginas do entregador: abertas pelo QR da comanda ou pelo link da rota, sem login. */
@Controller('public')
export class PublicRoutingController {
  constructor(private readonly routing: RoutingService) {}

  @Get('delivery/:token')
  delivery(@Param('token') token: string, @Ip() ip: string) {
    publicLimit(ip);
    return this.routing.publicDelivery(token);
  }

  @Get('route/:token')
  route(@Param('token') token: string, @Ip() ip: string) {
    publicLimit(ip);
    return this.routing.publicRoute(token);
  }

  @Post('link/:token/start')
  @HttpCode(200)
  start(@Param('token') token: string, @Ip() ip: string) {
    publicLimit(ip);
    return this.routing.startFromLink(token);
  }

  @Post('link/:token/orders/:orderId/delivered')
  @HttpCode(200)
  delivered(@Param('token') token: string, @Param('orderId', Uuid) orderId: string, @Ip() ip: string) {
    publicLimit(ip);
    return this.routing.markDelivered(token, orderId);
  }
}

@Module({
  imports: [OrdersModule],
  controllers: [RoutingController, PublicRoutingController],
  providers: [RoutingService, GeocoderService],
})
export class RoutingModule {}
