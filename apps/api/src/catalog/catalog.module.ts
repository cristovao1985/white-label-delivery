import { Body, Controller, Get, HttpCode, Ip, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { limiter } from '../common/rate-limit';
import { ValidateCouponDto } from '../coupons/coupons.dto';
import { PlaceOrderDto } from './catalog.dto';
import { CatalogService } from './catalog.service';

/**
 * Rotas públicas do catálogo online (sem login).
 * `:tenant` é o slug do cliente (subdomínio) ou o domínio próprio dele.
 */
/** Evita tentar códigos de cupom no chute: 30 tentativas a cada 10 minutos por IP. */
const couponLimit = limiter(30, 10 * 60 * 1000);

@Controller('public/catalog/:tenant')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  getTenant(@Param('tenant') tenant: string) {
    return this.catalog.getTenant(tenant);
  }

  @Get('stores/:store')
  getStoreMenu(@Param('tenant') tenant: string, @Param('store') store: string) {
    return this.catalog.getStoreMenu(tenant, store);
  }

  @Post('stores/:store/orders')
  placeOrder(@Param('tenant') tenant: string, @Param('store') store: string, @Body() dto: PlaceOrderDto) {
    return this.catalog.placeOrder(tenant, store, dto);
  }

  @Post('stores/:store/coupons/validate')
  @HttpCode(200)
  validateCoupon(@Param('tenant') tenant: string, @Param('store') store: string, @Body() dto: ValidateCouponDto, @Ip() ip: string) {
    couponLimit(ip);
    return this.catalog.validateCoupon(tenant, store, dto);
  }

  @Get('orders/:id')
  getOrder(@Param('tenant') tenant: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.catalog.getOrder(tenant, id);
  }
}

@Module({ controllers: [CatalogController], providers: [CatalogService] })
export class CatalogModule {}
