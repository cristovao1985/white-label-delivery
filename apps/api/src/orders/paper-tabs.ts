import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { byName } from '../common/by-name';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsUUID } from 'class-validator';
import { sql } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { assertModuleEnabled } from '../common/integration-access';
import { DatabaseService } from '../db/database.service';

/**
 * Comanda de papel lida pela câmera.
 *
 * A loja monta o modelo: o produto "valor na hora" da linha "Self-service R$" (opcional) e os itens
 * com quantidade (até 14). A comanda é impressa no navegador com o número e a versão do modelo num
 * código de quadradinhos; o celular lê a foto e lança o pedido pelo fluxo normal do balcão
 * (POST /stores/:id/orders com paperTab).
 */
export const PAPER_TAB_MAX_ITEMS = 14;

export interface PaperTabConfig {
  /** 0–15, vai impressa na comanda; muda a cada alteração do modelo */
  version: number;
  openPriceProductId: string | null;
  itemIds: string[];
  /** papel: A4 (2 por folha) ou bobina de 80 mm da impressora térmica; sem o campo, A4 */
  paper?: PaperSize;
}
export const PAPER_SIZES = ['a4', 'roll80'] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

class PaperTabDto {
  @IsOptional() @IsUUID() openPriceProductId?: string | null;
  @IsArray() @ArrayMaxSize(PAPER_TAB_MAX_ITEMS) @IsUUID('all', { each: true }) itemIds: string[];
  @IsOptional() @IsIn(PAPER_SIZES) paper?: PaperSize;
}

const Uuid = new ParseUUIDPipe();

@Injectable()
export class PaperTabsService {
  constructor(private readonly database: DatabaseService) {}

  /** Modelo + produtos que podem entrar na comanda (produtos comuns, fora pizzas). */
  async get(user: AuthUser, storeId: string) {
    await assertModuleEnabled(this.database.db, storeId, 'paperTab');
    return this.database.withTenant(user, async (trx) => {
      const store = await trx
        .selectFrom('stores as s')
        .innerJoin('tenants as t', 't.id', 's.tenantId')
        .select(['s.id', 's.name', 's.paperTab', 't.name as brandName'])
        .where('s.id', '=', storeId)
        .executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const products = await trx
        .selectFrom('products as p')
        .innerJoin('categories as c', 'c.id', 'p.categoryId')
        .select(['p.id', 'p.name', 'p.priceCents', 'p.promoPriceCents', 'p.openPrice', 'p.soldByWeight', 'p.isAvailable', 'p.categoryId', 'c.name as categoryName'])
        .where('p.storeId', '=', storeId)
        .where('c.kind', '=', 'standard')
        .orderBy('c.sortOrder')
        .orderBy('c.id')
        .execute();
      const rank = new Map([...new Set(products.map((p) => p.categoryId))].map((id, i) => [id, i]));
      products.sort((a, b) => rank.get(a.categoryId)! - rank.get(b.categoryId)! || byName(a, b));
      return { brandName: store.brandName, storeName: store.name, config: (store.paperTab as PaperTabConfig | null) ?? null, products };
    });
  }

  async save(user: AuthUser, storeId: string, dto: PaperTabDto) {
    await assertModuleEnabled(this.database.db, storeId, 'paperTab');
    const itemIds = [...new Set(dto.itemIds)];
    return this.database.withTenant(user, async (trx) => {
      const store = await trx.selectFrom('stores').select(['id', 'paperTab']).where('id', '=', storeId).forUpdate().executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const ids = [...itemIds, ...(dto.openPriceProductId ? [dto.openPriceProductId] : [])];
      const rows = ids.length
        ? await trx
            .selectFrom('products as p')
            .innerJoin('categories as c', 'c.id', 'p.categoryId')
            .select(['p.id', 'p.name', 'p.openPrice', 'p.soldByWeight'])
            .where('p.storeId', '=', storeId)
            .where('c.kind', '=', 'standard')
            .where('p.id', 'in', ids)
            .execute()
        : [];
      const byId = new Map(rows.map((r) => [r.id, r]));
      if (dto.openPriceProductId) {
        const p = byId.get(dto.openPriceProductId);
        if (!p) throw new BadRequestException('Produto do self-service não encontrado');
        if (!p.openPrice) throw new BadRequestException(`"${p.name}" precisa estar marcado como "Valor na hora" no cardápio`);
      }
      for (const id of itemIds) {
        const p = byId.get(id);
        if (!p) throw new BadRequestException('Um produto da comanda não foi encontrado');
        if (p.openPrice || p.soldByWeight) throw new BadRequestException(`"${p.name}" não pode entrar como item com quantidade (é por peso ou valor na hora)`);
      }
      const old = store.paperTab as PaperTabConfig | null;
      const config: PaperTabConfig = { version: old ? (old.version + 1) % 16 : 0, openPriceProductId: dto.openPriceProductId ?? null, itemIds, paper: dto.paper ?? old?.paper ?? 'a4' };
      await trx.updateTable('stores').set({ paperTab: JSON.stringify(config) }).where('id', '=', storeId).execute();
      return config;
    });
  }

  /** Pedidos do dia (horário de Brasília) já lançados com esta comanda, para avisar repetição. */
  async today(user: AuthUser, storeId: string, number: number) {
    await assertModuleEnabled(this.database.db, storeId, 'paperTab');
    return this.database.withTenant(user, (trx) =>
      trx
        .selectFrom('orders')
        .select(['id', 'number', 'totalCents', 'status', 'placedAt'])
        .where('storeId', '=', storeId)
        .where('paperTabNumber', '=', number)
        .where('status', '<>', 'cancelled')
        .where(sql<boolean>`(placed_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date`)
        .orderBy('placedAt', 'desc')
        .execute(),
    );
  }
}

@Controller()
@UseGuards(JwtAuthGuard)
export class PaperTabsController {
  constructor(private readonly tabs: PaperTabsService) {}

  @Get('stores/:storeId/paper-tab')
  @Roles('owner', 'manager', 'attendant')
  get(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.tabs.get(user, storeId);
  }

  @Put('stores/:storeId/paper-tab')
  @Roles('owner', 'manager')
  save(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: PaperTabDto) {
    return this.tabs.save(user, storeId, dto);
  }

  @Get('stores/:storeId/paper-tab/:number/today')
  @Roles('owner', 'manager', 'attendant')
  today(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('number', ParseIntPipe) number: number) {
    return this.tabs.today(user, storeId, number);
  }
}
