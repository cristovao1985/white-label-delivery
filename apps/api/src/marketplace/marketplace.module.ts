import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { sql } from 'kysely';
import { IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { DatabaseService } from '../db/database.service';
import { brandPhotos, photoPath } from '../photos/photo-path';
import { isOpenAt, nextOpening, type Shift, type SpecialDay } from '../stores/opening-hours';

class StoresQueryDto {
  @IsString() @Length(2, 80) city: string;
  @Matches(/^[A-Za-z]{2}$/) state: string;
  @IsOptional() @IsString() @MaxLength(60) q?: string;
}

interface MarketplaceRow {
  storeId: string;
  tenantSlug: string;
  storeSlug: string;
  storeName: string;
  brandName: string;
  logoUrl: string | null;
  coverUrl: string | null;
  primaryColor: string;
  neighborhood: string;
  city: string;
  state: string;
  timezone: string;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  acceptsDineIn: boolean;
  deliveryTimeMin: number;
  deliveryTimeMax: number;
  pickupTimeMin: number;
  pickupTimeMax: number;
  minOrderCents: number;
  isPaused: boolean;
  minFeeCents: number | null;
  nameMatch: boolean;
  hours: Shift[];
  special: SpecialDay[];
  products: { id: string; name: string; description: string | null; imageUrl: string | null; priceCents: number; fromPrice: boolean }[];
}

/**
 * Marketplace: lojas de todos os clientes que ligaram "Aparecer no marketplace".
 * A leitura entre clientes é feita só pelas funções do banco (marketplace_*), que devolvem dados públicos.
 */
@Injectable()
export class MarketplaceService {
  constructor(private readonly database: DatabaseService) {}

  async cities() {
    const { rows } = await sql<{ city: string; state: string; stores: number }>`SELECT * FROM marketplace_cities()`.execute(this.database.db);
    return rows;
  }

  async stores(city: string, state: string, q?: string) {
    const { rows } = await sql<MarketplaceRow>`SELECT * FROM marketplace_stores(${city}, ${state}, ${q?.trim() || null})`.execute(this.database.db);
    const slugs = [...new Set(rows.map((r) => r.tenantSlug))];
    const single = slugs.length
      ? new Set((await sql<{ slug: string }>`SELECT slug FROM marketplace_single_store(${slugs}::text[])`.execute(this.database.db)).rows.map((r) => r.slug))
      : new Set<string>();
    const now = new Date();
    const list = rows.map(({ hours, special, timezone, isPaused, ...s }) => {
      const isOpenNow = !isPaused && isOpenAt(now, timezone, hours, special);
      return {
      ...brandPhotos(s.tenantSlug, s),
      products: s.products?.map((p) => ({ ...p, imageUrl: photoPath('produto', p.id, p.imageUrl) })) ?? s.products,
      /** cliente com uma loja só: o link dispensa o nome da unidade */
      onlyStore: single.has(s.tenantSlug),
      isPaused,
      isOpenNow,
      /** fechada: quando abre (pausada não tem hora para voltar) */
      nextOpen: isOpenNow || isPaused ? null : nextOpening(now, timezone, hours, special),
      };
    });
    // abertas primeiro; na busca, quem bate no nome vem antes de quem só tem o produto
    return list.sort((a, b) => Number(b.isOpenNow) - Number(a.isOpenNow) || Number(b.nameMatch) - Number(a.nameMatch) || a.brandName.localeCompare(b.brandName, 'pt-BR'));
  }
}

@Controller('public/marketplace')
export class MarketplaceController {
  constructor(private readonly marketplace: MarketplaceService) {}

  @Get('cities')
  cities() {
    return this.marketplace.cities();
  }

  @Get('stores')
  stores(@Query() q: StoresQueryDto) {
    return this.marketplace.stores(q.city, q.state, q.q);
  }
}

@Module({ controllers: [MarketplaceController], providers: [MarketplaceService] })
export class MarketplaceModule {}
