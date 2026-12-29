import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import {
  CreateCategoryDto,
  CategoryGroupsDto,
  CategoryProductsGroupDto,
  CreateProductDto,
  ImportMenuDto,
  ReorderDto,
  SaveFlavorsDto,
  SaveOptionSizePricesDto,
  SaveSizesDto,
  SaveOptionGroupDto,
  UpdateCategoryDto,
  UpdateProductDto,
} from './menu.dto';
import { MenuImportService } from './menu-import.service';
import { MenuService } from './menu.service';

const Uuid = new ParseUUIDPipe();

@Controller()
@UseGuards(JwtAuthGuard)
export class MenuController {
  constructor(
    private readonly menu: MenuService,
    private readonly menuImport: MenuImportService,
  ) {}

  @Get('stores/:storeId/menu')
  @Roles('owner', 'manager', 'attendant', 'counter')
  getMenu(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.menu.getMenu(user, storeId);
  }

  /** Importa a planilha do cardápio (dryRun: só confere). Adiciona e atualiza, nunca apaga. */
  @Post('stores/:storeId/menu/import')
  @Roles('owner', 'manager')
  @HttpCode(200)
  importMenu(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: ImportMenuDto) {
    return this.menuImport.import(user, storeId, dto);
  }

  // ------------------------------------------------------------- categorias

  @Post('stores/:storeId/categories')
  @Roles('owner', 'manager')
  createCategory(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: CreateCategoryDto) {
    return this.menu.createCategory(user, storeId, dto);
  }

  @Put('stores/:storeId/categories/order')
  @Roles('owner', 'manager')
  @HttpCode(204)
  reorderCategories(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: ReorderDto) {
    return this.menu.reorderCategories(user, storeId, dto.ids);
  }

  @Patch('categories/:id')
  @Roles('owner', 'manager')
  updateCategory(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: UpdateCategoryDto) {
    return this.menu.updateCategory(user, id, dto);
  }

  @Delete('categories/:id')
  @Roles('owner', 'manager')
  @HttpCode(204)
  deleteCategory(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.menu.deleteCategory(user, id);
  }

  @Put('categories/:id/products/order')
  @Roles('owner', 'manager')
  @HttpCode(204)
  reorderProducts(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: ReorderDto) {
    return this.menu.reorderProducts(user, id, dto.ids);
  }

  // ------------------------------------------------------------------ pizza
  @Put('categories/:id/sizes')
  @Roles('owner', 'manager')
  saveSizes(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SaveSizesDto) {
    return this.menu.saveSizes(user, id, dto);
  }

  @Put('categories/:id/flavors')
  @Roles('owner', 'manager')
  saveFlavors(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SaveFlavorsDto) {
    return this.menu.saveFlavors(user, id, dto);
  }

  @Put('categories/:id/option-groups')
  @Roles('owner', 'manager')
  setCategoryGroups(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: CategoryGroupsDto) {
    return this.menu.setCategoryGroups(user, id, dto.groupIds);
  }

  @Put('categories/:id/products/option-group')
  @Roles('owner', 'manager')
  setGroupOnCategoryProducts(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: CategoryProductsGroupDto) {
    return this.menu.setGroupOnCategoryProducts(user, id, dto);
  }

  @Put('categories/:id/option-prices')
  @Roles('owner', 'manager')
  saveOptionSizePrices(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SaveOptionSizePricesDto) {
    return this.menu.saveOptionSizePrices(user, id, dto);
  }

  // --------------------------------------------------------------- produtos

  @Post('stores/:storeId/products')
  @Roles('owner', 'manager')
  createProduct(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: CreateProductDto) {
    return this.menu.createProduct(user, storeId, dto);
  }

  @Patch('products/:id')
  @Roles('owner', 'manager')
  updateProduct(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: UpdateProductDto) {
    return this.menu.updateProduct(user, id, dto);
  }

  /** Marcar como esgotado/disponível: atendente e cozinha também podem. */
  @Put('products/:id/available')
  setAvailable(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() body: { isAvailable: boolean }) {
    return this.menu.updateProduct(user, id, { isAvailable: Boolean(body.isAvailable) });
  }

  @Delete('products/:id')
  @Roles('owner', 'manager')
  @HttpCode(204)
  deleteProduct(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.menu.deleteProduct(user, id);
  }

  // ------------------------------------------------- grupos de complementos

  @Post('stores/:storeId/option-groups')
  @Roles('owner', 'manager')
  createOptionGroup(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: SaveOptionGroupDto) {
    return this.menu.createOptionGroup(user, storeId, dto);
  }

  @Put('option-groups/:id')
  @Roles('owner', 'manager')
  updateOptionGroup(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SaveOptionGroupDto) {
    return this.menu.updateOptionGroup(user, id, dto);
  }

  @Delete('option-groups/:id')
  @Roles('owner', 'manager')
  @HttpCode(204)
  deleteOptionGroup(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.menu.deleteOptionGroup(user, id);
  }
}

@Module({ controllers: [MenuController], providers: [MenuService, MenuImportService] })
export class MenuModule {}
