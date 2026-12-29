import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUrl, Length, Matches, Max, MaxLength, Min, MinLength, IsUUID, ValidateIf, ValidateNested } from 'class-validator';
import { IsImageRef } from '../common/image-ref';
import { SLUG_REGEX } from '../auth/auth.dto';
import { CreateStoreDto, NeighborhoodNames, OpeningHourDto } from '../stores/stores.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Segmento: texto livre (o painel sugere uma lista, mas dá para digitar qualquer um). */
const segment = { message: 'Segmento: de 2 a 60 letras' };
/** campo opcional: texto vazio vira "não informado" */
const trimOrUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value);
export const REQUEST_STATUSES = ['new', 'contacted', 'approved', 'rejected'] as const;
/** de onde vem o cardápio que o cliente já usa (formulário de cadastro) */
export const MENU_PLATFORMS = ['anotaai', 'cardapioweb', 'sisfood', 'ifood', 'ideliv', 'goomer', 'whatsapp', 'other', 'none'] as const;

/** Formulário "Quero usar" da landing page. */
export class SignupRequestDto {
  @Transform(trim) @IsString() @Length(2, 120) businessName: string;
  @Transform(trim) @IsString() @Length(2, 120) contactName: string;
  @Transform(trim) @IsEmail({}, { message: 'Informe um e-mail válido' }) @MaxLength(200) email: string;
  @Transform(trim) @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Informe um telefone com DDD' }) phone: string;
  @Transform(trim) @IsString() @Length(2, 80) city: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)) @Matches(/^[A-Z]{2}$/, { message: 'UF inválida' }) state: string;
  @Transform(trim) @IsString() @Length(2, 60, segment) segment: string;
  @IsInt() @Min(1) @Max(1000) storesCount: number;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(1000) message?: string;
  /** logo do negócio (enviada no formulário, reduzida no navegador) ou link https:// */
  @IsOptional() @Transform(trimOrUndefined) @IsImageRef() logoUrl?: string;
  /** link do cardápio que já usa (ex.: pedido.anota.ai/minhaloja): sem https://, completamos */
  @IsOptional()
  @Transform(({ value }) => {
    const v = typeof value === 'string' ? value.trim() : '';
    if (!v) return undefined;
    return /^https?:\/\//i.test(v) ? v : `https://${v}`;
  })
  @IsUrl({ require_tld: true, protocols: ['http', 'https'] }, { message: 'Link do cardápio inválido' })
  @MaxLength(500)
  menuUrl?: string;
  @IsOptional() @IsIn(MENU_PLATFORMS) menuPlatform?: (typeof MENU_PLATFORMS)[number];
  /** bairros onde entrega, marcados na lista da cidade */
  @IsOptional() @NeighborhoodNames() neighborhoods?: string[];
  /** armadilha para robôs: campo escondido que pessoas não preenchem */
  @IsOptional() @IsString() website?: string;
}

/** Valores padrão: cliente direto, mínimo e comissão da revenda (1000 = 10%). Por loja, por mês. */
export class PlatformSettingsDto {
  @IsInt() @Min(0) @Max(100_000_00) directPriceCents: number;
  @IsInt() @Min(0) @Max(100_000_00) resellerMinPriceCents: number;
  @IsInt() @Min(0) @Max(10_000) resellerCommissionBps: number;
}

/** Revendedor. Mínimo e comissão vazios (null) = valem os padrões. */
export class CreateResellerDto {
  @Transform(trim) @IsString() @Length(2, 120) name: string;
  @Transform(trim) @IsEmail({}, { message: 'Informe um e-mail válido' }) @MaxLength(200) email: string;
  @IsOptional() @Transform(trimOrUndefined) @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Informe o WhatsApp com DDD' }) phone?: string;
  @IsOptional() @Transform(trimOrUndefined) @IsString() @MaxLength(30) document?: string;
  @IsOptional() @Transform(trimOrUndefined) @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_00) minPriceCents?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) commissionBps?: number | null;
}

const trimOrNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
export class UpdateResellerDto {
  @ValidateIf((_, v) => v !== undefined) @Transform(trim) @IsString() @Length(2, 120) name?: string;
  @ValidateIf((_, v) => v !== undefined) @Transform(trim) @IsEmail({}, { message: 'Informe um e-mail válido' }) @MaxLength(200) email?: string;
  @IsOptional() @Transform(trimOrNull) @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Informe o WhatsApp com DDD' }) phone?: string | null;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(30) document?: string | null;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(2000) notes?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_00) minPriceCents?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(10_000) commissionBps?: number | null;
  @ValidateIf((_, v) => v !== undefined) @IsBoolean() isActive?: boolean;
}

/** Mensalidade por loja (null = valor padrão ou o mínimo da revenda). resellerId: só o super admin; null = cliente direto. */
export class TenantBillingDto {
  @IsOptional() @IsInt() @Min(0) @Max(100_000_00) monthlyPriceCents?: number | null;
  @IsOptional() @IsUUID() resellerId?: string | null;
}

export class PlatformLoginDto {
  @IsEmail() email: string;
  @IsString() password: string;
}

export class LoginCodeDto {
  @IsString() @MaxLength(2000) challenge: string;
  @IsString() @MinLength(6) @MaxLength(20) code: string;
}

export class CodeDto {
  @IsString() @MinLength(6) @MaxLength(20) code: string;
}

export class PasswordDto {
  @IsString() @MaxLength(200) password: string;
}

export class UpdateRequestDto {
  @IsOptional() @IsIn(REQUEST_STATUSES) status?: (typeof REQUEST_STATUSES)[number];
  @IsOptional() @IsString() @MaxLength(2000) notes?: string | null;
}

/** Aprovação: cria o cliente (tenant) e o usuário dono com senha provisória. */
export class ApproveRequestDto {
  @Transform(trim) @IsString() @Length(2, 120) businessName: string;
  @Matches(SLUG_REGEX, { message: 'Endereço: use letras minúsculas, números e hífen' }) slug: string;
  @Transform(trim) @IsString() @MinLength(2) ownerName: string;
  @Transform(trim) @IsEmail() ownerEmail: string;
}

export class SupportAccessDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(300) reason?: string;
}

/** Apps de delivery liberados numa loja (contratados à parte). */
export class StoreIntegrationsDto {
  @IsBoolean() ifood: boolean;
  @IsBoolean() quero: boolean;
  @IsOptional() @IsBoolean() ninetyNine?: boolean;
  /** atendente de IA no WhatsApp */
  @IsOptional() @IsBoolean() base87?: boolean;
  /** módulos: monitor da cozinha, totem e comanda de papel */
  @IsOptional() @IsBoolean() kds?: boolean;
  @IsOptional() @IsBoolean() totem?: boolean;
  @IsOptional() @IsBoolean() paperTab?: boolean;
  /** Oxe TV (mídia indoor) */
  @IsOptional() @IsBoolean() tv?: boolean;
}

export class UpdateTenantDto {
  @IsBoolean() isActive: boolean;
}

/**
 * Endereço do catálogo do cliente: subdomínio da plataforma (ps-delivery.oxedelivery.com) ou domínio próprio
 * (pedidos.psdelivery.com.br). Vazio = sem endereço curto (os links usam /c/{endereço}).
 */
export class TenantDomainDto {
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .replace(/[/?#].*$/, '') || null
      : value,
  )
  @IsOptional()
  @Matches(/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, { message: 'Endereço inválido. Ex.: sualoja.oxedelivery.com' })
  domain?: string | null;
}

/** Login do dono (e-mail e/ou WhatsApp): vazio = sem esse login. Pelo menos um dos dois. */
export class OwnerLoginDto {
  @Transform(trimOrUndefined) @IsOptional() @IsEmail({}, { message: 'Informe um e-mail válido' }) @MaxLength(200) email?: string;
  @Transform(trimOrUndefined) @IsOptional() @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Informe o WhatsApp com DDD' }) phone?: string;
}

/** Bairros da primeira loja; sem taxa, entram desativados. */
export class ClientNeighborhoodsDto {
  @NeighborhoodNames() names: string[];
  @IsOptional() @IsInt() @Min(0) @Max(1_000_00) feeCents?: number | null;
}

/** "Novo cliente" pela plataforma: empresa + dono (com senha de primeiro acesso) + primeira loja, de uma vez. */
export class CreateClientDto {
  // empresa
  @Transform(trim) @IsString() @Length(2, 120) businessName: string;
  @Matches(SLUG_REGEX, { message: 'Endereço: use letras minúsculas, números e hífen' }) slug: string;
  @Transform(trim) @IsString() @Length(2, 60, segment) segment: string;
  @Transform(trim) @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Informe um telefone com DDD' }) phone: string;

  // dono
  @Transform(trim) @IsString() @Length(2, 120) ownerName: string;
  /** opcional: sem e-mail, o dono entra pelo WhatsApp (campo phone) */
  @IsOptional() @Transform(trimOrUndefined) @IsEmail({}, { message: 'Informe um e-mail válido' }) @MaxLength(200) ownerEmail?: string;
  @IsString() @MinLength(8, { message: 'A senha precisa de pelo menos 8 caracteres' }) @MaxLength(100) password: string;
  /** envia o e-mail de boas-vindas (com link para criar a própria senha) */
  @IsOptional() @IsBoolean() sendWelcomeEmail?: boolean;

  // primeira loja
  @ValidateNested() @Type(() => CreateStoreDto) store: CreateStoreDto;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => OpeningHourDto) @ArrayMaxSize(50) hours?: OpeningHourDto[];
  @IsOptional() @ValidateNested() @Type(() => ClientNeighborhoodsDto) neighborhoods?: ClientNeighborhoodsDto;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(2000) notes?: string;

  /** mensalidade por loja; vazio = valor padrão (ou o mínimo da revenda) */
  @IsOptional() @IsInt() @Min(0) @Max(100_000_00) monthlyPriceCents?: number;
  /** cliente de uma revenda (só o super admin escolhe) */
  @IsOptional() @IsUUID() resellerId?: string;
}
