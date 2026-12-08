import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsInt, IsISO8601, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';

export class CreateWaiterDto {
  @IsString() @Length(1, 80) name: string;
  /** só números, com DDD (e opcionalmente 55) */
  @IsOptional() @Matches(/^\d{10,13}$/, { message: 'Telefone com DDD, só números' }) phone?: string | null;
  /** % de comissão (quando a loja paga comissão) */
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(50) commissionPercent?: number;
}

export class UpdateWaiterDto extends PartialType(CreateWaiterDto) {
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class WaiterPeriodDto {
  @IsISO8601({ strict: true }) from: string; // YYYY-MM-DD
  @IsISO8601({ strict: true }) to: string;
}

export class WaiterPaymentDto extends WaiterPeriodDto {
  /** bônus (+) ou desconto (-) */
  @IsOptional() @IsInt() @Min(-10_000_000) @Max(10_000_000) adjustmentCents?: number;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  /** pago com o dinheiro da gaveta: lança a sangria no caixa aberto */
  @IsOptional() @IsBoolean() fromCash?: boolean;
}
