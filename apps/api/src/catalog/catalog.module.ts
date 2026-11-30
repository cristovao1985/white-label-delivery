import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { PlaceOrderDto } from './catalog.dto';
import { CatalogService } from './catalog.service';

/**
 * Rotas públicas do catálogo online (sem login).
 * `:tenant` é o slug do cliente (subdomínio) ou o domínio próprio dele.
 */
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

  @Get('orders/:id')
  getOrder(@Param('tenant') tenant: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.catalog.getOrder(tenant, id);
  }
}

@Module({ controllers: [CatalogController], providers: [CatalogService] })
export class CatalogModule {}
