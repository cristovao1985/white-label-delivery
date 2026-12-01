import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { normalizeCode } from './coupon-rules';

export class CreateCouponDto {
  @Transform(({ value }) => (typeof value === 'string' ? normalizeCode(value) : value))
  @Matches(/^[A-Z0-9_-]{3,30}$/, { message: 'Código: 3 a 30 letras, números, hífen ou _' })
  code: string;
  @IsOptional() @IsString() @MaxLength(140) description?: string | null;
  @IsIn(['percent', 'fixed', 'free_delivery']) type: 'percent' | 'fixed' | 'free_delivery';
  /** percent: 1–100 · fixed: centavos · free_delivery: 0 */
  @IsInt() @Min(0) @Max(10_000_000) value: number;
  @IsOptional() @IsInt() @Min(1) maxDiscountCents?: number | null;
  @IsOptional() @IsInt() @Min(0) minOrderCents?: number;
  @IsOptional() @IsISO8601() startsAt?: string | null;
  @IsOptional() @IsISO8601() endsAt?: string | null;
  @IsOptional() @IsInt() @Min(1) usageLimit?: number | null;
  @IsOptional() @IsInt() @Min(1) perCustomerLimit?: number | null;
  @IsOptional() @IsBoolean() firstOrderOnly?: boolean;
  /** vazio = todas as lojas */
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) storeIds?: string[] | null;
  @IsOptional() @IsBoolean() isPublic?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateCouponDto extends PartialType(CreateCouponDto) {}

export class ValidateCouponDto {
  @IsString() @MaxLength(40) code: string;
  @IsIn(['delivery', 'pickup', 'dine_in']) type: 'delivery' | 'pickup' | 'dine_in';
  /** prévia: o cliente informa o que vê na tela; o valor final é recalculado ao gravar o pedido */
  @IsInt() @Min(0) subtotalCents: number;
  @IsInt() @Min(0) deliveryFeeCents: number;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
}
