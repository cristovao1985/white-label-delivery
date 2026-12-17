import { IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** R$ 1.000.000,00: teto de segurança para valores digitados */
const MAX_CENTS = 100_000_000;

export class OpenCashDto {
  /** fundo de troco na gaveta */
  @IsInt() @Min(0) @Max(MAX_CENTS) openingCents: number;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
}

export const MOVEMENT_KINDS = ['withdrawal', 'deposit'] as const;
export const MOVEMENT_CATEGORIES = ['courier', 'waiter', 'supplier', 'expense', 'owner', 'change', 'tab', 'advance', 'other'] as const;

export class CashMovementDto {
  /** sangria (saiu dinheiro) ou reforço (entrou troco) */
  @IsIn(MOVEMENT_KINDS) kind: (typeof MOVEMENT_KINDS)[number];
  @IsIn(MOVEMENT_CATEGORIES) category: (typeof MOVEMENT_CATEGORIES)[number];
  @IsInt() @Min(1) @Max(MAX_CENTS) amountCents: number;
  @IsOptional() @IsString() @MaxLength(200) description?: string;
  @IsOptional() @IsUUID() courierId?: string;
  @IsOptional() @IsUUID() waiterId?: string;
}

export class CloseCashDto {
  /** dinheiro contado na gaveta na hora de fechar */
  @IsInt() @Min(0) @Max(MAX_CENTS) countedCashCents: number;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
}

export class CashPeriodDto {
  @IsISO8601({ strict: true }) from: string; // YYYY-MM-DD
  @IsISO8601({ strict: true }) to: string;
}
