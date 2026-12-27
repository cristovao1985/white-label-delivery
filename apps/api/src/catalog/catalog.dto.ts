import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsInt,
  IsNumber,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { STORE_PAYMENTS, VOUCHER_BRANDS, type StorePayment } from '../common/voucher';

export class CartOptionDto {
  @IsUUID() optionId: string;
  @IsInt() @Min(1) @Max(99) quantity: number;
}

export class PizzaPickDto {
  @IsUUID() categoryId: string;
  @IsUUID() sizeId: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(4) @IsUUID('all', { each: true }) flavorIds: string[];
}

export class CartItemDto {
  /** produto comum… */
  @IsOptional() @IsUUID() productId?: string;
  /** …ou pizza montada (tamanho + sabores) */
  @IsOptional() @ValidateNested() @Type(() => PizzaPickDto) pizza?: PizzaPickDto;
  /** unidades; no produto vendido por peso, porções de 100 g (até 50 kg; o limite de 99 vale para os outros).
   *  Fração (3,47 = 347 g) só em produto por peso lançado pela loja: quem confere é o priceCart. */
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(500) quantity: number;
  @IsOptional() @IsString() @MaxLength(200) notes?: string;
  /** só no produto "valor na hora" (lançado pela loja): o valor de uma unidade */
  @IsOptional() @IsInt() @Min(1) @Max(1_000_000) priceCents?: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => CartOptionDto) @ArrayMaxSize(100) options: CartOptionDto[];
}

export class CustomerDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  /** Telefone com DDD; aceita máscara, guardamos só os dígitos */
  @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Telefone inválido' }) phone: string;
}

export class AddressDto {
  @IsOptional() @Matches(/^\d{5}-?\d{3}$/, { message: 'CEP inválido' }) zipCode?: string;
  @IsString() @MinLength(2) @MaxLength(120) street: string;
  /** casa sem número: fica "s/n" */
  @IsOptional() @IsString() @MaxLength(20) number?: string;
  @IsOptional() @IsString() @MaxLength(80) complement?: string;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @IsUUID() neighborhoodId: string;
  /** "Estou no endereço de entrega": GPS do celular do cliente (opcional, só para a rota do entregador) */
  @IsOptional() @IsLatitude() latitude?: number;
  @IsOptional() @IsLongitude() longitude?: number;
  /** precisão informada pelo celular, em metros */
  @IsOptional() @IsInt() @Min(0) @Max(100000) accuracyM?: number;
}

export class PlaceOrderDto {
  @IsIn(['delivery', 'pickup', 'dine_in']) type: 'delivery' | 'pickup' | 'dine_in';
  @ValidateNested() @Type(() => CustomerDto) customer: CustomerDto;
  @IsOptional() @ValidateNested() @Type(() => AddressDto) address?: AddressDto;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(20) tableLabel?: string;
  @IsIn(STORE_PAYMENTS) paymentMethod: StorePayment;
  /** bandeira do vale-refeição (só quando a forma é voucher) */
  @IsOptional() @IsIn(VOUCHER_BRANDS) paymentBrand?: string;
  @IsOptional() @IsInt() @Min(0) changeForCents?: number;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CartItemDto) items: CartItemDto[];
  /** Cupom de desconto (validado e calculado de novo aqui, nunca pelo navegador) */
  @IsOptional() @IsString() @MaxLength(40) couponCode?: string;
  /** Total que o cliente viu na tela. Se o preço mudou, o pedido é recusado para ele revisar. */
  @IsOptional() @IsInt() @Min(0) expectedTotalCents?: number;
  /** Pedido agendado: quando o cliente quer receber/retirar (vazio = o quanto antes) */
  @IsOptional() @IsISO8601() scheduledFor?: string;
  /** Usar o prêmio do cartão fidelidade (conferido aqui pelo telefone) */
  @IsOptional() @IsBoolean() useLoyaltyReward?: boolean;
  /** Prêmio do programa de pontos escolhido pelo cliente (saldo e desconto conferidos aqui) */
  @IsOptional() @IsUUID() pointsRewardId?: string;
  /** De qual link o cliente veio (?origem=instagram); inválido ou vazio = sem marcação */
  @IsOptional()
  @Transform(({ value }) => {
    const v = typeof value === 'string' ? value.trim().toLowerCase().slice(0, 30) : '';
    return /^[a-z0-9_-]+$/.test(v) ? v : undefined;
  })
  @IsString()
  source?: string;
}

export class SlotsQueryDto {
  @IsIn(['delivery', 'pickup', 'dine_in']) type: 'delivery' | 'pickup' | 'dine_in';
}

export class ReviewDto {
  @IsInt() @Min(1) @Max(5) rating: number;
  @IsOptional() @IsString() @MaxLength(500) comment?: string;
}

export class LoyaltyCheckDto {
  @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Telefone inválido' }) phone: string;
}
