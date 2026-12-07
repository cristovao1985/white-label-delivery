import { Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Put, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsBoolean, IsHexColor, IsIn, IsObject, IsOptional, IsString, IsUrl, MaxLength, MinLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AllowPendingPassword, AuthUser, CurrentUser, Roles, ForKitchen } from '../common/auth-user';
import { IsImageRef } from '../common/image-ref';
import { isStoreRestricted } from '../common/store-scope';
import { DatabaseService } from '../db/database.service';

export class UpdateBrandingDto {
  @IsOptional() @IsString() @MinLength(2) displayName?: string;
  /** link https:// ou a imagem enviada pelo painel (base64), como as fotos de produto */
  @IsOptional() @IsImageRef() logoUrl?: string | null;
  @IsOptional() @IsUrl({ require_tld: false }) faviconUrl?: string | null;
  @IsOptional() @IsImageRef() coverUrl?: string | null;
  /** frase curta abaixo do nome no catálogo; vazio = sem frase */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() || null : value))
  @IsString()
  @MaxLength(80)
  tagline?: string | null;
  /** aparência do cardápio: lista (padrão) ou categorias em grade */
  @IsOptional() @IsIn(['list', 'grid']) menuLayout?: 'list' | 'grid';
  /** destaques no topo do cardápio */
  @IsOptional() @IsBoolean() showPromos?: boolean;
  @IsOptional() @IsBoolean() showPopular?: boolean;
  @IsOptional() @IsHexColor() primaryColor?: string;
  @IsOptional() @IsHexColor() secondaryColor?: string;
  @IsOptional() @IsString() fontFamily?: string | null;
  @IsOptional() @IsObject() extra?: Record<string, unknown>;
}

const BRANDING_COLUMNS = [
  'displayName',
  'logoUrl',
  'faviconUrl',
  'coverUrl',
  'tagline',
  'menuLayout',
  'showPromos',
  'showPopular',
  'primaryColor',
  'secondaryColor',
  'fontFamily',
  'extra',
] as const;

@Injectable()
export class BrandingService {
  constructor(private readonly database: DatabaseService) {}

  get(tenantId: string) {
    return this.database.withTenant({ tenantId }, (trx) =>
      trx
        .selectFrom('tenantBranding as b')
        .innerJoin('tenants as t', 't.id', 'b.tenantId')
        .select(BRANDING_COLUMNS.map((c) => `b.${c}` as const))
        .select(['t.slug', 't.customDomain'])
        .where('b.tenantId', '=', tenantId)
        .executeTakeFirstOrThrow(),
    );
  }

  update(user: AuthUser, dto: UpdateBrandingDto) {
    // logo, cores e nome valem para todas as lojas da marca
    if (isStoreRestricted(user)) throw new ForbiddenException('A identidade visual vale para todas as lojas: só quem acessa todas pode alterar');
    return this.database.withTenant(user, (trx) =>
      trx
        .updateTable('tenantBranding')
        .set({ ...dto, extra: dto.extra ? JSON.stringify(dto.extra) : undefined })
        .where('tenantId', '=', user.tenantId)
        .returning(BRANDING_COLUMNS)
        .executeTakeFirstOrThrow(),
    );
  }

  /** Usado pelo catálogo e pela tela de login para aplicar a cara do cliente. */
  async getPublicBySlugOrDomain(slugOrDomain: string) {
    const tenant = await this.database.db
      .selectFrom('tenants')
      .select(['id', 'slug'])
      .where((eb) => eb.or([eb('slug', '=', slugOrDomain), eb('customDomain', '=', slugOrDomain)]))
      .where('isActive', '=', true)
      .executeTakeFirst();
    if (!tenant) throw new NotFoundException();
    return this.get(tenant.id);
  }
}

@Controller()
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @Get('branding')
  @UseGuards(JwtAuthGuard)
  @ForKitchen()
  @AllowPendingPassword()
  get(@CurrentUser() user: AuthUser) {
    return this.branding.get(user.tenantId);
  }

  @Put('branding')
  @UseGuards(JwtAuthGuard)
  @Roles('owner', 'manager')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateBrandingDto) {
    return this.branding.update(user, dto);
  }

  @Get('public/tenants/:slugOrDomain/branding')
  getPublic(@Param('slugOrDomain') slugOrDomain: string) {
    return this.branding.getPublicBySlugOrDomain(slugOrDomain);
  }
}

@Module({ controllers: [BrandingController], providers: [BrandingService], exports: [BrandingService] })
export class BrandingModule {}
