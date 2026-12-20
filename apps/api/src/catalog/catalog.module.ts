import { Body, Controller, Get, HttpCode, Ip, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { limiter } from '../common/rate-limit';
import { ValidateCouponDto } from '../coupons/coupons.dto';
import { LoyaltyCheckDto, PlaceOrderDto, ReviewDto, SlotsQueryDto } from './catalog.dto';
import { CatalogService } from './catalog.service';

/**
 * Rotas públicas do catálogo online (sem login).
 * `:tenant` é o slug do cliente (subdomínio) ou o domínio próprio dele.
 */
/** Evita tentar códigos de cupom no chute: 30 tentativas a cada 10 minutos por IP. */
const couponLimit = limiter(30, 10 * 60 * 1000);
/** Consulta de selos por telefone: o mesmo limite (não vira lista de clientes). */
const loyaltyLimit = limiter(30, 10 * 60 * 1000);
const reviewLimit = limiter(10, 10 * 60 * 1000);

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

  /** Dias e horários para agendar o pedido */
  @Get('stores/:store/slots')
  getSlots(@Param('tenant') tenant: string, @Param('store') store: string, @Query() q: SlotsQueryDto) {
    return this.catalog.getSlots(tenant, store, q.type);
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

  /** Celular digitado na finalização: nome, último bairro e selos (mesmo limite da consulta de selos) */
  @Post('stores/:store/customer')
  @HttpCode(200)
  lookupCustomer(@Param('tenant') tenant: string, @Param('store') store: string, @Body() dto: LoyaltyCheckDto, @Ip() ip: string) {
    loyaltyLimit(ip);
    return this.catalog.lookupCustomer(tenant, store, dto.phone);
  }

  @Get('orders/:id')
  getOrder(@Param('tenant') tenant: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.catalog.getOrder(tenant, id);
  }

  /** Página de avaliação (link enviado pelo WhatsApp) */
  @Get('orders/:id/review')
  getReviewable(@Param('tenant') tenant: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.catalog.getReviewable(tenant, id);
  }

  @Post('orders/:id/review')
  reviewOrder(@Param('tenant') tenant: string, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ReviewDto, @Ip() ip: string) {
    reviewLimit(ip);
    return this.catalog.reviewOrder(tenant, id, dto);
  }
}

@Module({ controllers: [CatalogController], providers: [CatalogService], exports: [CatalogService] })
export class CatalogModule {}
