import { Body, Controller, Get, HttpCode, Ip, Post, Query, UseGuards } from '@nestjs/common';
import { AllowPendingPassword, AuthUser, CurrentUser } from '../common/auth-user';
import { limiter } from '../common/rate-limit';
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, ResetPasswordDto } from './auth.dto';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';

const loginLimit = limiter(20, 15 * 60 * 1000); // 20 tentativas de login a cada 15 min por IP
const forgotByIp = limiter(10, 60 * 60 * 1000); // 10 pedidos de link por hora por IP
const forgotByEmail = limiter(3, 60 * 60 * 1000); // 3 e-mails por hora para o mesmo endereço
const resetLimit = limiter(20, 15 * 60 * 1000);

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Ip() ip: string) {
    loginLimit(ip);
    return this.auth.login(dto);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @AllowPendingPassword()
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /** Esqueci minha senha: envia o link por e-mail (resposta igual, exista ou não a conta). */
  @Post('forgot-password')
  @HttpCode(200)
  forgot(@Body() dto: ForgotPasswordDto, @Ip() ip: string) {
    forgotByIp(ip);
    forgotByEmail(`${dto.tenantSlug.toLowerCase()}|${dto.email.toLowerCase()}`);
    return this.auth.forgotPassword(dto);
  }

  @Get('reset-password')
  check(@Query('token') token: string, @Ip() ip: string) {
    resetLimit(ip);
    return this.auth.checkResetToken(token);
  }

  @Post('reset-password')
  @HttpCode(200)
  reset(@Body() dto: ResetPasswordDto, @Ip() ip: string) {
    resetLimit(ip);
    return this.auth.resetPassword(dto);
  }

  @Post('change-password')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  @AllowPendingPassword()
  change(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(user, dto);
  }
}
