import { IsEmail, IsString, Matches, MinLength } from 'class-validator';

export const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

export class SignupDto {
  @IsString() @MinLength(2) businessName: string;
  @Matches(SLUG_REGEX, { message: 'slug: use letras minúsculas, números e hífen' }) slug: string;
  @IsString() @MinLength(2) ownerName: string;
  @IsEmail() email: string;
  @IsString() @MinLength(8) password: string;
}

export class LoginDto {
  @IsString() tenantSlug: string;
  @IsEmail() email: string;
  @IsString() password: string;
}
