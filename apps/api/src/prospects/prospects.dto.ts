import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value);
const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
export const PROSPECT_STATUSES = ['new', 'contacted', 'interested', 'client', 'discarded'] as const;
const INSTAGRAM = /^$|^@?[\w.]{1,60}$|instagram\.com\/[\w.]+/i;

class CityDto {
  @Transform(trim) @IsString() @Length(2, 80, { message: 'Informe a cidade' }) city: string;
  @Transform(upper) @Matches(/^[A-Z]{2}$/, { message: 'UF inválida' }) state: string;
}

export class SearchProspectsDto extends CityDto {
  @Transform(trim) @IsString() @Length(2, 60, { message: 'Informe o tipo de loja' }) category: string;
  /** próxima página, com o centro devolvido pela primeira busca */
  @IsOptional() @IsInt() @Min(0) @Max(100) start?: number;
  @IsOptional() @IsLatitude() latitude?: number;
  @IsOptional() @IsLongitude() longitude?: number;
}

export class CreateProspectDto extends CityDto {
  @Transform(trim) @IsString() @Length(2, 200, { message: 'Informe o nome da loja' }) name: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) category?: string;
  @IsOptional() @Transform(trim) @Matches(/^$|^[\d\s()+-]{8,20}$/, { message: 'Informe um telefone com DDD' }) phone?: string;
  @IsOptional() @Transform(trim) @Matches(INSTAGRAM, { message: 'Instagram: informe o @ ou o link do perfil' }) instagram?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

/** Página "Indicar uma loja" do site. */
export class SuggestStoreDto extends CityDto {
  @Transform(trim) @IsString() @Length(2, 120, { message: 'Informe o nome da loja' }) name: string;
  @IsOptional() @Transform(trim) @Matches(/^$|^[\d\s()+-]{10,20}$/, { message: 'Informe o WhatsApp da loja com DDD, ou deixe em branco' }) phone?: string;
  /** armadilha para robôs: campo escondido que pessoas não preenchem */
  @IsOptional() @IsString() website?: string;
}

export class UpdateProspectDto {
  /** o vendedor conhece o dono: a loja vai para o topo */
  @IsOptional() @IsBoolean() knowsOwner?: boolean;
  @IsOptional() @IsIn(PROSPECT_STATUSES) status?: (typeof PROSPECT_STATUSES)[number];
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @IsOptional() @Transform(trim) @Matches(INSTAGRAM, { message: 'Instagram: informe o @ ou o link do perfil' }) instagram?: string;
}
