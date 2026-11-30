import { IsEmail, IsString } from 'class-validator';

export const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

export class LoginDto {
  @IsString() tenantSlug: string;
  @IsEmail() email: string;
  @IsString() password: string;
}
