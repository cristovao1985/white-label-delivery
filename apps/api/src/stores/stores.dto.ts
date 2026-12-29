import { PartialType } from '@nestjs/mapped-types';
import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { STORE_PAYMENTS, VOUCHER_BRANDS, type StorePayment } from '../common/voucher';
import { SLUG_REGEX } from '../auth/auth.dto';

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIME_MSG = { message: 'horário no formato HH:MM' };

export class CreateStoreDto {
  @IsString() @MinLength(2) name: string;
  @Matches(SLUG_REGEX, { message: 'slug: use letras minúsculas, números e hífen' }) slug: string;
  @IsOptional() @IsString() phone?: string;

  @Matches(/^\d{5}-?\d{3}$/, { message: 'CEP inválido' }) zipCode: string;
  @IsString() @MinLength(2) street: string;
  @IsString() @MinLength(1) number: string;
  @IsOptional() @IsString() complement?: string;
  @IsString() @MinLength(2) neighborhood: string;
  @IsString() @MinLength(2) city: string;
  @IsString() @Length(2, 2) state: string;
  @IsLatitude() latitude: number;
  @IsLongitude() longitude: number;
  @IsOptional() @IsString() timezone?: string;

  @IsOptional() @IsBoolean() acceptsDelivery?: boolean;
  @IsOptional() @IsBoolean() acceptsPickup?: boolean;
  @IsOptional() @IsBoolean() acceptsDineIn?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(600) deliveryTimeMin?: number;
  @IsOptional() @IsInt() @Min(0) @Max(600) deliveryTimeMax?: number;
  @IsOptional() @IsInt() @Min(0) @Max(600) pickupTimeMin?: number;
  @IsOptional() @IsInt() @Min(0) @Max(600) pickupTimeMax?: number;
  @IsOptional() @IsInt() @Min(0) minOrderCents?: number;
  /** pizza com mais de um sabor: cobra pelo sabor mais caro (highest) ou pela média (average) */
  @IsOptional() @IsIn(['highest', 'average']) pizzaPricing?: 'highest' | 'average';
  /** aparece no marketplace da plataforma (busca por cidade) */
  @IsOptional() @IsBoolean() showInMarketplace?: boolean;
  /** aceita pedido agendado (dia e horário escolhidos pelo cliente) */
  @IsOptional() @IsBoolean() acceptsScheduled?: boolean;
  /** número do pedido recomeça do 1 todo dia (vira às 5h, fuso da loja) */
  @IsOptional() @IsBoolean() dailyOrderNumbers?: boolean;
  /** pedido do cardápio/app vai direto para preparo (agendado continua esperando o aceite) */
  @IsOptional() @IsBoolean() autoPrepareCatalog?: boolean;
  /** pedido lançado no painel vai direto para preparo (padrão do formulário) */
  @IsOptional() @IsBoolean() autoPrepareManual?: boolean;
  /** usa garçons (campo Garçom no pedido de mesa, cadastro e acerto) */
  @IsOptional() @IsBoolean() useWaiters?: boolean;
  /** mesas numeradas do salão (1 até este número); 0 = não usa */
  @IsOptional() @IsInt() @Min(0) @Max(300) tableCount?: number;
  /** som de pedido novo e se repete até o pedido ser aceito */
  @IsOptional() @IsIn(['chime', 'bell', 'phone', 'alarm', 'horn', 'hotel']) alertSound?: 'chime' | 'bell' | 'phone' | 'alarm' | 'horn' | 'hotel';
  @IsOptional() @IsBoolean() alertRepeat?: boolean;
  /** finaliza sozinho o pedido em aberto há mais de 24 horas */
  @IsOptional() @IsBoolean() autoFinishOrders?: boolean;
  @IsOptional() @IsBoolean() askReview?: boolean;
  /** vende fiado (pagar depois) */
  @IsOptional() @IsBoolean() acceptsTab?: boolean;
  /** formas de pagamento aceitas no cardápio online e no robô */
  @IsOptional() @IsArray() @ArrayMinSize(1, { message: 'Marque pelo menos uma forma de pagamento' }) @ArrayUnique() @IsIn(STORE_PAYMENTS, { each: true }) paymentMethods?: StorePayment[];
  /** bandeiras de vale-refeição aceitas */
  @IsOptional() @IsArray() @ArrayUnique() @IsIn(VOUCHER_BRANDS, { each: true }) voucherBrands?: string[];
  /** taxa de serviço nos pedidos de mesa/comanda; null = não cobra */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(30) serviceFeePercent?: number | null;
  /** garçom recebe a taxa de serviço cobrada ou uma comissão paga pela loja */
  @IsOptional() @IsIn(['service_fee', 'commission']) waiterPayMode?: 'service_fee' | 'commission';
  /** comissão de quem lança os itens no painel, sobre o que cada pessoa vendeu; null = não paga */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.1) @Max(50) staffCommissionPercent?: number | null;
}

/** Pausar (por um tempo ou até alguém retomar) e retomar os pedidos. */
export class PauseDto {
  @IsBoolean() isPaused: boolean;
  @IsOptional() @IsInt() @Min(5) @Max(720) minutes?: number;
}

export class UpdateStoreDto extends PartialType(CreateStoreDto) {
  @IsOptional() @IsBoolean() isPaused?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class OpeningHourDto {
  @IsInt() @Min(0) @Max(6) weekday: number; // 0 = domingo
  @Matches(TIME_REGEX, TIME_MSG) opensAt: string;
  @Matches(TIME_REGEX, TIME_MSG) closesAt: string; // menor que opensAt = vira a meia-noite
}

export class SetOpeningHoursDto {
  @ValidateNested({ each: true })
  @Type(() => OpeningHourDto)
  @ArrayMaxSize(50)
  hours: OpeningHourDto[];
}

export class SpecialHourDto {
  @IsISO8601({ strict: true }) date: string; // YYYY-MM-DD
  @IsBoolean() isClosed: boolean;
  @IsOptional() @Matches(TIME_REGEX, TIME_MSG) opensAt?: string;
  @IsOptional() @Matches(TIME_REGEX, TIME_MSG) closesAt?: string;
  @IsOptional() @IsString() note?: string;
}

export class CreateNeighborhoodDto {
  @IsString() @MinLength(2) name: string;
  @IsString() @MinLength(2) city: string;
  @IsInt() @Min(0) feeCents: number;
  @IsOptional() @IsInt() @Min(0) minOrderCents?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(300) extraTimeMin?: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/** Nome de bairro em lista (busca pela cidade, formulário de cadastro). */
export const NeighborhoodNames = () =>
  applyDecorators(
    Transform(({ value }) => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : v)) : value)),
    IsArray(),
    ArrayMinSize(1, { message: 'Marque pelo menos um bairro' }),
    ArrayMaxSize(200, { message: 'No máximo 200 bairros por vez' }),
    Length(2, 80, { each: true, message: 'Bairro: de 2 a 80 letras' }),
  );

/** Vários bairros de uma vez, com a mesma taxa. Sem taxa, entram desativados até a loja definir. */
export class AddNeighborhoodsDto {
  @IsString() @Length(2, 80) city: string;
  @NeighborhoodNames() names: string[];
  @IsOptional() @IsInt() @Min(0) @Max(1_000_00) feeCents?: number | null;
}

/** Mesma taxa em vários bairros já cadastrados (e liga os que estavam desativados). */
export class SetNeighborhoodsFeeDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID(undefined, { each: true }) ids: string[];
  @IsInt() @Min(0) @Max(1_000_00) feeCents: number;
}

export class UpdateNeighborhoodDto extends PartialType(CreateNeighborhoodDto) {}
