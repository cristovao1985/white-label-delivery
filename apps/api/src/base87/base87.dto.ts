import { OmitType, PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { AddressDto, CartItemDto, CartOptionDto, CustomerDto, PlaceOrderDto } from '../catalog/catalog.dto';

/** Igual ao item do catálogo, mas `options` pode faltar (produto sem adicional). */
export class Base87ItemDto extends OmitType(CartItemDto, ['options', 'priceCents'] as const) {
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => CartOptionDto) @ArrayMaxSize(100) options?: CartOptionDto[];
}

/** O mesmo corpo do catálogo. O total simulado é obrigatório: o cliente só diz "sim" a um valor que viu. */
export class Base87OrderDto extends OmitType(PlaceOrderDto, ['items', 'expectedTotalCents', 'source'] as const) {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => Base87ItemDto) items: Base87ItemDto[];
  @IsInt({ message: 'Simule o pedido antes e envie o total em expectedTotalCents' }) @Min(0) expectedTotalCents: number;
}

class SimulateAddressDto extends PartialType(OmitType(AddressDto, ['neighborhoodId'] as const)) {
  @IsUUID('all', { message: 'Informe o neighborhoodId' }) neighborhoodId: string;
}

/** Simular no meio da conversa: nome, rua e pagamento ainda podem faltar. */
export class Base87SimulateDto extends PartialType(OmitType(PlaceOrderDto, ['type', 'items', 'address', 'customer', 'source'] as const)) {
  @IsIn(['delivery', 'pickup', 'dine_in']) type: PlaceOrderDto['type'];
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => Base87ItemDto) items: Base87ItemDto[];
  @IsOptional() @ValidateNested() @Type(() => SimulateAddressDto) address?: SimulateAddressDto;
  @IsOptional() @ValidateNested() @Type(() => CustomerDto) customer?: CustomerDto;
}

export class PhoneQueryDto {
  @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Envie ?telefone= com DDD, só números' }) telefone: string;
}

export class CancelRequestDto {
  @IsOptional() @IsString() @MaxLength(200) motivo?: string;
}

export class Base87ConnectDto {
  /** vazio = usa o token já guardado */
  @IsOptional() @Matches(/^\s*b87c_[\w.~+/=-]{8,300}\s*$/, { message: 'O token da Base87 começa com b87c_' }) token?: string;
}

export class CancelAnswerDto {
  @IsBoolean() accept: boolean;
}
