import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

// ------------------------------------------------------------- categorias

export class CreateCategoryDto {
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}

export class ReorderDto {
  @IsArray() @IsUUID('all', { each: true }) @ArrayMaxSize(500) ids: string[];
}

// --------------------------------------------------------------- produtos

export class CreateProductDto {
  @IsUUID() categoryId: string;
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsUrl({ require_tld: false }) imageUrl?: string | null;
  @IsInt() @Min(0) priceCents: number;
  @IsOptional() @IsInt() @Min(0) promoPriceCents?: number | null;
  @IsOptional() @IsString() @MaxLength(60) sku?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(100) serves?: number | null;
  @IsOptional() @IsBoolean() showInCatalog?: boolean;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
  /** Grupos de complementos, na ordem em que aparecem para o cliente. */
  @IsOptional() @IsArray() @IsUUID('all', { each: true }) @ArrayMaxSize(30) optionGroupIds?: string[];
}

export class UpdateProductDto extends PartialType(CreateProductDto) {}

// ------------------------------------------------- grupos de complementos

export class OptionDto {
  /** Informe o id para atualizar uma opção existente; sem id, cria uma nova. */
  @IsOptional() @IsUUID() id?: string;
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string | null;
  @IsInt() @Min(0) priceCents: number;
  @IsOptional() @IsInt() @Min(1) @Max(99) maxQuantity?: number;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
}

export class SaveOptionGroupDto {
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  /** 0 = opcional; 1 ou mais = obrigatório escolher pelo menos N */
  @IsInt() @Min(0) @Max(99) minSelect: number;
  @IsInt() @Min(1) @Max(99) maxSelect: number;
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OptionDto)
  @ArrayMaxSize(200)
  options: OptionDto[];
}
