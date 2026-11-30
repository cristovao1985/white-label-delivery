import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

const PASSWORD_MIN = 8;

export class LoginDto {
  @IsString() tenantSlug: string;
  @IsEmail() email: string;
  @IsString() password: string;
}

export class ForgotPasswordDto {
  @IsString() @MaxLength(60) tenantSlug: string;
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
