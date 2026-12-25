import { Body, Controller, Get, HttpCode, Ip, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { ChangePasswordDto } from '../auth/auth.dto';
import { limiter } from '../common/rate-limit';
import { CreateClientDto, OwnerLoginDto, PlatformLoginDto, SupportAccessDto, TenantBillingDto, UpdateTenantDto } from './platform.dto';
import { PlatformService } from './platform.service';
import { CurrentReseller, PendingPasswordOk, ResellerAuthGuard, ResellerUser } from './reseller-auth.guard';
import { ResellersService } from './resellers.service';

const Uuid = new ParseUUIDPipe();
const loginLimit = limiter(10, 15 * 60 * 1000); // 10 tentativas a cada 15 min por IP
const passwordLimit = limiter(10, 15 * 60 * 1000);

@Controller('reseller/auth')
export class ResellerLoginController {
  constructor(private readonly resellers: ResellersService) {}

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: PlatformLoginDto, @Ip() ip: string) {
    loginLimit(ip);
    return this.resellers.login(dto.email, dto.password);
  }
}

/** Painel do revendedor. Toda rota de cliente confere antes se o cliente é dele (own). */
@Controller('reseller')
@UseGuards(ResellerAuthGuard)
export class ResellerController {
  constructor(
    private readonly platform: PlatformService,
    private readonly resellers: ResellersService,
  ) {}

  @Get('me')
  @PendingPasswordOk()
  me(@CurrentReseller() r: ResellerUser) {
    return this.resellers.me(r.resellerId);
  }

  @Post('auth/change-password')
  @HttpCode(200)
  @PendingPasswordOk()
  changePassword(@CurrentReseller() r: ResellerUser, @Body() dto: ChangePasswordDto) {
    passwordLimit(r.resellerId);
    return this.resellers.changePassword(r.resellerId, dto.currentPassword, dto.newPassword);
  }

  @Get('tenants')
  tenants(@CurrentReseller() r: ResellerUser) {
    return this.platform.listTenants(r.resellerId);
  }

  @Post('tenants')
  createClient(@CurrentReseller() r: ResellerUser, @Body() dto: CreateClientDto) {
    return this.platform.createClient(r, dto);
  }

  @Put('tenants/:id/billing')
  async setBilling(@CurrentReseller() r: ResellerUser, @Param('id', Uuid) id: string, @Body() dto: TenantBillingDto) {
    await this.resellers.own(r.resellerId, id);
    return this.resellers.setBilling(r, id, dto);
  }

  @Post('tenants/:id/support-access')
  async supportAccess(@CurrentReseller() r: ResellerUser, @Param('id', Uuid) id: string, @Body() dto: SupportAccessDto) {
    await this.resellers.own(r.resellerId, id);
    return this.platform.supportAccess(r, id, dto.reason);
  }

  @Post('tenants/:id/reset-owner-password')
  async resetOwnerPassword(@CurrentReseller() r: ResellerUser, @Param('id', Uuid) id: string) {
    await this.resellers.own(r.resellerId, id);
    return this.platform.resetOwnerPassword(r, id);
  }

  @Get('tenants/:id/owner-login')
  async getOwnerLogin(@CurrentReseller() r: ResellerUser, @Param('id', Uuid) id: string) {
    await this.resellers.own(r.resellerId, id);
    return this.platform.getOwnerLogin(id);
  }

  @Put('tenants/:id/owner-login')
  async setOwnerLogin(@CurrentReseller() r: ResellerUser, @Param('id', Uuid) id: string, @Body() dto: OwnerLoginDto) {
    await this.resellers.own(r.resellerId, id);
    return this.platform.setOwnerLogin(r, id, dto);
  }

  @Patch('tenants/:id')
  async setActive(@CurrentReseller() r: ResellerUser, @Param('id', Uuid) id: string, @Body() dto: UpdateTenantDto) {
    await this.resellers.own(r.resellerId, id);
    return this.platform.setTenantActive(r, id, dto.isActive);
  }
}
