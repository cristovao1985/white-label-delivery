import { PartialType } from '@nestjs/mapped-types';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export const VEHICLES = ['motorcycle', 'bicycle', 'car', 'on_foot'] as const;
export const PAY_TYPES = ['fixed_per_delivery', 'percent_of_fee', 'daily'] as const;
/** 'full_fee' = apelido de percent_of_fee 100% ("fica com a taxa de entrega") */
export const PAY_TYPES_INPUT = [...PAY_TYPES, 'full_fee'] as const;

export class CreateCourierDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Telefone inválido' }) phone: string;
  @IsOptional() @IsString() @MaxLength(20) document?: string | null;
  @IsIn(VEHICLES) vehicle: (typeof VEHICLES)[number];
  @IsOptional() @IsString() @MaxLength(10) vehiclePlate?: string | null;
  /**
   * fixed_per_delivery: payValue = centavos por pedido entregue
   * percent_of_fee:     payValue = % da taxa de entrega × 100 (ex.: 8000 = 80%)
   * daily:              payValue = centavos por dia trabalhado
   */
  @IsIn(PAY_TYPES_INPUT, { message: 'Forma de pagamento inválida' }) payType: (typeof PAY_TYPES_INPUT)[number];
  @IsInt() @Min(0) @Max(10_000_00) payValue: number;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Lojas em que trabalha. Vazio = atende todas as lojas. */
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) @ArrayMaxSize(100) storeIds?: string[];
}

export class UpdateCourierDto extends PartialType(CreateCourierDto) {}

export class DispatchDto {
  /** null = despachar sem entregador definido (ex.: motoboy de aplicativo) */
  @IsOptional() @IsUUID() courierId?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @IsUUID('all', { each: true }) orderIds: string[];
  /** já entregue: cria a rota e conclui os pedidos na hora ("Quem entregou?") */
  @IsOptional() @IsBoolean() complete?: boolean;
}

/** Paradas pendentes na nova ordem (pode trazer pendentes de outras saídas do mesmo entregador). */
export class OrganizeRouteDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsUUID('all', { each: true }) orderIds: string[];
}

export class AssignCourierDto {
  @IsOptional() @IsUUID() courierId?: string | null;
}

export class CreatePaymentDto {
  @IsISO8601({ strict: true }) from: string;
  @IsISO8601({ strict: true }) to: string;
  @IsOptional() @IsUUID() storeId?: string;
  /** bônus (+) ou desconto (-), em centavos */
  @IsOptional() @IsInt() @Min(-1_000_000) @Max(1_000_000) adjustmentCents?: number;
  /** fiado do entregador descontado deste pagamento, em centavos */
  @IsOptional() @IsInt() @Min(0) @Max(10_000_000) tabDiscountCents?: number;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
}

export class ReportQueryDto {
  @IsISO8601({ strict: true }) from: string; // YYYY-MM-DD
  @IsISO8601({ strict: true }) to: string;
  @IsOptional() @IsUUID() storeId?: string;
}
