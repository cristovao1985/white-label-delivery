import { PartialType } from '@nestjs/mapped-types';
import { Transform, Type } from 'class-transformer';

/** texto curto: espaços extras saem; vazio vira null (sem selo) */
const badgeText = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() || null : value);
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { IsImageRef } from '../common/image-ref';
import { cleanSaleDays } from '../common/sale-days';

// ------------------------------------------------------------- categorias

export class CreateCategoryDto {
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** pizza: tamanhos na categoria, preço do sabor por tamanho, meio a meio */
  @IsOptional() @IsIn(['standard', 'pizza']) kind?: 'standard' | 'pizza';
  /** tamanhos e sabores: nome do item ("Pizza", "Açaí") — vazio = automático */
  @IsOptional() @IsString() @MaxLength(40) itemLabel?: string | null;
  /** como chamar as escolhas da tabela */
  @IsOptional() @IsIn(['Sabor', 'Produto', 'Opção']) choiceLabel?: 'Sabor' | 'Produto' | 'Opção';
  /** foto da categoria (grade do cardápio): link https:// ou imagem em base64; null = usa a do primeiro produto */
  @IsOptional() @IsImageRef() imageUrl?: string | null;
  /** monitor da cozinha: em qual tela os itens aparecem (none = não passa pela cozinha) */
  @IsOptional() @IsIn(['kitchen', 'kitchen2', 'grill', 'bar', 'none']) kitchenStation?: 'kitchen' | 'kitchen2' | 'grill' | 'bar' | 'none';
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
  /** link https:// ou imagem em base64 */
  @IsOptional() @IsImageRef() imageUrl?: string | null;
  @IsInt() @Min(0) priceCents: number;
  @IsOptional() @IsInt() @Min(0) promoPriceCents?: number | null;
  @IsOptional() @IsString() @MaxLength(60) sku?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(100) serves?: number | null;
  @IsOptional() @IsBoolean() showInCatalog?: boolean;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
  /** dias em que é vendido (0 = domingo … 6 = sábado); null ou vazio = todos */
  @IsOptional() @Transform(cleanSaleDays) @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) saleDays?: number[] | null;
  /** vendido a cada 100 g: o preço é o de 100 g e o cliente escolhe de 100 em 100 g */
  @IsOptional() @IsBoolean() soldByWeight?: boolean;
  /** valor na hora (ex.: self-service por valor): o preço é informado ao lançar; fora do cardápio online */
  @IsOptional() @IsBoolean() openPrice?: boolean;
  /** selo no card do catálogo ("Promoção", "Mais vendido", "Novo"…); null = sem selo */
  @IsOptional() @Transform(badgeText) @IsString() @MaxLength(20) badge?: string | null;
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

// ------------------------------------------------------------------ pizza

export class SizeDto {
  @IsOptional() @IsUUID() id?: string;
  @IsString() @MinLength(1) @MaxLength(40) name: string;
  @IsOptional() @IsInt() @Min(1) @Max(64) slices?: number | null;
  @IsInt() @Min(1) @Max(4) maxFlavors: number;
}

export class SaveSizesDto {
  @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => SizeDto) sizes: SizeDto[];
}

export class FlavorDto {
  /** sem id = sabor novo */
  @IsOptional() @IsUUID() id?: string;
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  /** foto do sabor: link https:// ou base64 (vazio/null = sem foto) */
  @IsOptional() @IsString() imageUrl?: string | null;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
  /** dias em que é vendido; ausente = mantém os salvos, null = todos */
  @IsOptional() @Transform(cleanSaleDays) @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) saleDays?: number[] | null;
  /** { sizeId: centavos | null } — null ou ausente = não vende nesse tamanho */
  @IsObject() prices: Record<string, number | null>;
  /** { sizeId: centavos | null } — preço promocional por tamanho; ausente = mantém as promoções salvas */
  @IsOptional() @IsObject() promoPrices?: Record<string, number | null>;
}

export class SaveFlavorsDto {
  @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => FlavorDto) flavors: FlavorDto[];
}

/** Liga ou tira um grupo de todos os produtos da categoria. */
export class CategoryProductsGroupDto {
  @IsUUID() groupId: string;
  @IsBoolean() linked: boolean;
  /** ao ligar: aparece antes dos outros grupos do produto */
  @IsOptional() @IsBoolean() first?: boolean;
}

export class CategoryGroupsDto {
  @IsArray() @IsUUID('all', { each: true }) @ArrayMaxSize(20) groupIds: string[];
}

export class OptionSizePriceDto {
  @IsUUID() optionId: string;
  @IsUUID() sizeId: string;
  @IsOptional() @IsInt() @Min(0) priceCents?: number | null;
}

export class SaveOptionSizePricesDto {
  @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => OptionSizePriceDto) prices: OptionSizePriceDto[];
}

// ------------------------------------------------------ importar planilha

export class ImportSizePriceDto {
  @IsString() @MinLength(1) @MaxLength(40) size: string;
  @IsInt() @Min(0) @Max(100_000_000) priceCents: number;
  /** quantos sabores cabem no tamanho, quando o arquivo diz (só vale para tamanho novo) */
  @IsOptional() @IsInt() @Min(1) @Max(4) maxFlavors?: number;
}

/** Uma linha da planilha (o painel lê o CSV e manda as linhas já separadas). */
export class ImportRowDto {
  /** número da linha na planilha, para as mensagens de erro */
  @IsInt() @Min(1) line: number;
  @IsString() @MinLength(1) @MaxLength(80) category: string;
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) priceCents?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000) promoPriceCents?: number | null;
  @IsOptional() @IsString() @MaxLength(60) sku?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) serves?: number | null;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
  @IsOptional() @IsBoolean() showInCatalog?: boolean;
  @IsOptional() @Transform(cleanSaleDays) @IsArray() @ArrayMaxSize(7) @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) saleDays?: number[] | null;
  @IsOptional() @IsString() @MaxLength(2000) imageUrl?: string;
  @IsOptional() @Transform(badgeText) @IsString() @MaxLength(20) badge?: string | null;
  /** pizza/açaí: preço por tamanho */
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => ImportSizePriceDto) sizePrices?: ImportSizePriceDto[];
  /** nomes dos grupos de complementos já cadastrados na loja */
  @IsOptional() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(80, { each: true }) optionGroups?: string[];
}


export class ImportOptionDto {
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsInt() @Min(0) @Max(100_000_000) priceCents: number;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
  /** quantas vezes o cliente pode escolher a mesma opção (ex.: 2× bacon); ausente = 1 */
  @IsOptional() @IsInt() @Min(1) @Max(99) maxQuantity?: number;
  /** preço da opção em cada tamanho (borda R$ 8 na média, R$ 12 na grande) */
  @IsOptional() @IsArray() @ArrayMaxSize(12) @ValidateNested({ each: true }) @Type(() => ImportSizePriceDto) sizePrices?: ImportSizePriceDto[];
}

/** Grupo de complementos vindo de outra plataforma (cria se não existir; opções iguais são atualizadas). */
export class ImportGroupDto {
  @IsString() @MinLength(1) @MaxLength(80) name: string;
  @IsInt() @Min(0) @Max(99) minSelect: number;
  @IsInt() @Min(1) @Max(99) maxSelect: number;
  @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => ImportOptionDto) options: ImportOptionDto[];
}

/** Bordas, massas e adicionais que valem para a categoria de pizza inteira. */
export class ImportCategoryGroupsDto {
  @IsString() @MinLength(1) @MaxLength(80) category: string;
  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) groups: string[];
}

export class ImportNeighborhoodDto {
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsInt() @Min(0) @Max(10_000_000) feeCents: number;
}

export class ImportMenuDto {
  @IsArray() @ArrayMaxSize(3000) @ValidateNested({ each: true }) @Type(() => ImportRowDto) rows: ImportRowDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ImportGroupDto) groups?: ImportGroupDto[];
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ImportCategoryGroupsDto) categoryGroups?: ImportCategoryGroupsDto[];
  /** bairros de entrega com a taxa (na cidade da loja) */
  @IsOptional() @IsArray() @ArrayMaxSize(1000) @ValidateNested({ each: true }) @Type(() => ImportNeighborhoodDto) neighborhoods?: ImportNeighborhoodDto[];
  /** true: só confere e mostra o que vai acontecer, sem gravar */
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
