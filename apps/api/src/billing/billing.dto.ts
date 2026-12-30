import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, registerDecorator } from 'class-validator';
import { normalizePhone } from '../common/phone';
import { cleanTaxId, isTaxId } from '../common/tax-id';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);
export const UFS = 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');

const TaxId = () => (target: object, propertyName: string) =>
  registerDecorator({ name: 'taxId', target: target.constructor, propertyName, options: { message: 'CPF ou CNPJ inválido' }, validator: { validate: (v) => typeof v === 'string' && isTaxId(v) } });

/** Data que existe no calendário (31/02 não passa). */
const IsoDate = () => (target: object, propertyName: string) =>
  registerDecorator({
    name: 'isoDate',
    target: target.constructor,
    propertyName,
    options: { message: 'Data inválida' },
    validator: { validate: (v) => typeof v === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v) },
  });

/** Quem paga a mensalidade. O serviço de pagamento exige tudo, menos o complemento. */
export class PayerDto {
  @Transform(trim) @IsString() @Length(2, 100, { message: 'Informe o nome ou a razão social' }) legalName: string;
  @Transform(({ value }) => (typeof value === 'string' ? cleanTaxId(value) : value)) @TaxId() document: string;
  @Transform(trim) @IsEmail({}, { message: 'Informe um e-mail válido' }) @MaxLength(200) email: string;
  @Transform(({ value }) => (typeof value === 'string' ? (normalizePhone(value)?.slice(2) ?? value) : value)) @Matches(/^\d{10,11}$/, { message: 'Informe o telefone com DDD' }) phone: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/\D/g, '') : value)) @Matches(/^\d{8}$/, { message: 'CEP inválido' }) zipCode: string;
  @Transform(trim) @IsString() @Length(2, 100, { message: 'Informe a rua' }) street: string;
  @Transform(trim) @IsString() @Length(1, 15, { message: 'Informe o número (ou S/N)' }) number: string;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(100) complement?: string | null;
  @Transform(trim) @IsString() @Length(2, 60, { message: 'Informe o bairro' }) district: string;
  @Transform(trim) @IsString() @Length(2, 60, { message: 'Informe a cidade' }) city: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)) @IsIn(UFS, { message: 'UF inválida' }) state: string;
}

/** Liga ou desliga a mensalidade automática. O dia do vencimento é o dia desta data. */
export class BillingAccountDto {
  @IsBoolean() enabled: boolean;
  @IsOptional() @IsoDate() nextDueDate?: string;
}

/** Fatura avulsa (instalação, ajuste, mensalidade refeita). */
export class CreateInvoiceDto {
  @Transform(trim) @IsString() @Length(1, 120, { message: 'Escreva do que é a fatura' }) description: string;
  @IsInt() @Min(1) @Max(100_000_00) amountCents: number;
  @IsoDate() dueDate: string;
}

export class MarkPaidDto {
  @IsoDate() paidOn: string;
  @IsOptional() @Transform(trimOrNull) @IsString() @MaxLength(300) note?: string | null;
}
