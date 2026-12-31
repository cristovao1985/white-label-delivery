import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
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
import { CartItemDto } from '../catalog/catalog.dto';

export const MANUAL_CHANNELS = ['counter', 'phone', 'whatsapp', 'instagram', 'facebook', 'ifood', 'ninety_nine_food', 'quero', 'rappi', 'aiqfome', 'other'] as const;
export const MANUAL_PAYMENTS = ['cash', 'pix', 'credit_card', 'debit_card', 'voucher', 'online', 'marketplace', 'tab'] as const;

export class ManualCustomerDto {
  /** Opcional no balcão/mesa: sem nome, o pedido usa "Mesa X" ou "Balcão" */
  @IsOptional() @IsString() @MaxLength(80) name?: string;
  @IsOptional() @Matches(/^[\d\s()+-]{8,20}$/, { message: 'Telefone inválido' }) phone?: string;
  /** Cadastro escolhido na lista (fiado: a conta é desta pessoa) */
  @IsOptional() @IsUUID() id?: string;
  /** Entregador ainda sem cadastro de cliente (fiado) */
  @IsOptional() @IsUUID() courierId?: string;
}

export class ManualAddressDto {
  @IsOptional() @Matches(/^\d{5}-?\d{3}$/, { message: 'CEP inválido' }) zipCode?: string;
  @IsString() @MinLength(2) @MaxLength(120) street: string;
  /** casa sem número: fica "s/n" */
  @IsOptional() @IsString() @MaxLength(20) number?: string;
  @IsOptional() @IsString() @MaxLength(80) complement?: string;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
  /** Bairro cadastrado (define a taxa padrão) ... */
  @IsOptional() @IsUUID() neighborhoodId?: string;
  /** ... ou um bairro fora da lista, digitado pelo gestor */
  @IsOptional() @IsString() @MaxLength(80) neighborhoodName?: string;
}

/** Comanda de papel lida pela câmera: número impresso e a foto (JPEG em base64), como comprovante */
export class PaperTabRefDto {
  @IsInt() @Min(1) @Max(999) number: number;
  @IsOptional() @IsString() @MaxLength(900_000) @Matches(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/, { message: 'Foto inválida' }) photo?: string;
}

/** Corrigir pedido já concluído: dados e valores, sem mexer nos itens nem nos preços da época. Só muda o que vier. */
export class CorrectOrderDto {
  @IsString() @MinLength(3, { message: 'Escreva o motivo da correção' }) @MaxLength(300) reason: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) customerName?: string;
  /** vazio apaga o telefone */
  @IsOptional() @Matches(/^([\d\s()+-]{8,20})?$/, { message: 'Telefone inválido' }) customerPhone?: string;
  @IsOptional() @IsIn(MANUAL_PAYMENTS) paymentMethod?: (typeof MANUAL_PAYMENTS)[number];
  @IsOptional() @IsInt() @Min(0) @Max(100_000) deliveryFeeCents?: number;
  @IsOptional() @IsInt() @Min(0) discountCents?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) extraFeeCents?: number;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
}

export class ReopenOrderDto {
  @IsString() @MinLength(3, { message: 'Escreva o motivo' }) @MaxLength(300) reason: string;
}

/** Somar itens numa conta aberta (site do garçom): só entra o que é novo. */
export class AddItemsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CartItemDto) items: CartItemDto[];
  /** garçom que está atendendo: entra se a conta ainda não tem um */
  @IsOptional() @IsUUID() waiterId?: string;
}

/** Abrir a mesa sem itens (a comanda sai com o QR antes do primeiro pedido) */
export class OpenTableDto {
  @IsString() @MinLength(1) @MaxLength(20) tableLabel: string;
  @IsOptional() @IsInt() @Min(1) @Max(99) people?: number;
  @IsOptional() @IsUUID() waiterId?: string;
}

export class ManualOrderDto {
  @IsIn(MANUAL_CHANNELS) channel: (typeof MANUAL_CHANNELS)[number];
  /** Código do pedido na outra plataforma (ex.: #4821 do iFood) */
  @IsOptional() @IsString() @MaxLength(40) externalDisplayId?: string;
  @IsIn(['delivery', 'pickup', 'dine_in']) type: 'delivery' | 'pickup' | 'dine_in';
  /** Mesa ou comanda (consumo no local). Vazio = consumo no balcão */
  @IsOptional() @IsString() @MaxLength(20) tableLabel?: string;
  /** Pessoas na mesa; null apaga, sem o campo fica como estava */
  @IsOptional() @IsInt() @Min(1) @Max(99) people?: number | null;
  @ValidateNested() @Type(() => ManualCustomerDto) customer: ManualCustomerDto;
  @IsOptional() @ValidateNested() @Type(() => ManualAddressDto) address?: ManualAddressDto;
  /** Sobrescreve a taxa do bairro (ex.: taxa combinada por telefone) */
  @IsOptional() @IsInt() @Min(0) @Max(100_000) deliveryFeeCents?: number;
  @IsOptional() @IsInt() @Min(0) discountCents?: number;
  /** Troca de pontos: o desconto é o do prêmio (no lugar do desconto digitado) */
  @IsOptional() @IsUUID() pointsRewardId?: string;
  /** Taxa extra em valor (ex.: cobrir a taxa de outra plataforma); soma no total */
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000) extraFeeCents?: number;
  /** Vazio: o cliente escolhe na hora de pagar (obrigatório para concluir) */
  @IsOptional() @IsIn(MANUAL_PAYMENTS) paymentMethod?: (typeof MANUAL_PAYMENTS)[number] | null;
  @IsOptional() @IsInt() @Min(0) changeForCents?: number;
  @IsOptional() @IsBoolean() isPaid?: boolean;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => CartItemDto) items: CartItemDto[];
  /** Só na criação: já entra em "Fazendo" (padrão) ou fica em "Pedido" */
  @IsOptional() @IsBoolean() startPreparing?: boolean;
  /** Garçom do pedido de mesa (loja que usa garçons); null tira o garçom */
  @IsOptional() @IsUUID() waiterId?: string | null;
  /** Mesa/comanda: cobra a taxa de serviço da loja (padrão sim); false = cliente não quis pagar */
  @IsOptional() @IsBoolean() serviceFee?: boolean;
  /** Só na criação: pedido lançado pela leitura da comanda de papel */
  @IsOptional() @ValidateNested() @Type(() => PaperTabRefDto) paperTab?: PaperTabRefDto;
}
