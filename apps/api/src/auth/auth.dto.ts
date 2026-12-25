import { IsBoolean, IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

const PASSWORD_MIN = 8;

export class LoginDto {
  /** só quando o mesmo login e senha valem em mais de um negócio (a pessoa escolheu na tela) e em versões antigas do painel */
  @IsOptional() @IsString() @MaxLength(60) tenantSlug?: string;
  /** e-mail ou WhatsApp */
  @IsOptional() @IsString() @MaxLength(200) login?: string;
  /** versões antigas do painel mandam o login neste campo */
  @IsOptional() @IsString() @MaxLength(200) email?: string;
  @IsString() password: string;
  /** "Manter conectado neste aparelho": sessão de 60 dias (senão, 12 horas) */
  @IsOptional() @IsBoolean() remember?: boolean;
}

export class ForgotPasswordDto {
  @IsEmail({}, { message: 'Informe um e-mail válido' }) email: string;
}

export class ResetPasswordDto {
  @IsString() @MaxLength(100) token: string;
  @IsString() @MinLength(PASSWORD_MIN, { message: `A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres` }) @MaxLength(100) password: string;
}

export class ChangePasswordDto {
  @IsString() currentPassword: string;
  @IsString() @MinLength(PASSWORD_MIN, { message: `A nova senha precisa ter pelo menos ${PASSWORD_MIN} caracteres` }) @MaxLength(100) newPassword: string;
}
