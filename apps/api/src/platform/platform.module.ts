import { Body, Controller, Get, HttpCode, Ip, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { limiter } from '../common/rate-limit';
import { CurrentAdmin, PlatformAdmin, PlatformAuthGuard } from './platform-auth.guard';
import { ApproveRequestDto, CodeDto, CreateClientDto, CreateResellerDto, LoginCodeDto, OwnerLoginDto, PasswordDto, PlatformLoginDto, PlatformSettingsDto, REQUEST_STATUSES, SignupRequestDto, StoreIntegrationsDto, SupportAccessDto, TenantBillingDto, TenantDomainDto, UpdateRequestDto, UpdateResellerDto, UpdateTenantDto } from './platform.dto';
import { MailService } from '../mail/mail.service';
import { PlatformService } from './platform.service';
import { ResellerController, ResellerLoginController } from './reseller.controller';
import { ResellersService } from './resellers.service';
import { TwoFactorService } from './two-factor.service';

const Uuid = new ParseUUIDPipe();

const requestLimit = limiter(5, 60 * 60 * 1000); // 5 envios por hora por IP
const loginLimit = limiter(10, 15 * 60 * 1000); // 10 tentativas a cada 15 min por IP
const codeLimit = limiter(30, 15 * 60 * 1000); // o limite por administrador fica no banco (TwoFactorService)
const passwordLimit = limiter(10, 15 * 60 * 1000); // confirmar a senha para vincular o celular

const mailTestLimit = limiter(10, 60 * 60 * 1000); // 10 e-mails de teste por hora

/** Formulário da landing page (sem login). */
@Controller('public/signup-requests')
export class PublicSignupController {
  constructor(private readonly platform: PlatformService) {}

  @Post()
  @HttpCode(201)
  create(@Body() dto: SignupRequestDto, @Ip() ip: string) {
    requestLimit(ip);
    return this.platform.createRequest(dto);
  }
}

/** Área da plataforma: administradores aprovam solicitações e gerenciam clientes. */
@Controller('platform')
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly twoFactor: TwoFactorService,
    private readonly resellers: ResellersService,
    private readonly mail: MailService,
  ) {}

  /** Manda um e-mail de teste para o próprio administrador e mostra a resposta do servidor. */
  @Post('mail-test')
  @HttpCode(200)
  @UseGuards(PlatformAuthGuard)
  async mailTest(@CurrentAdmin() admin: PlatformAdmin) {
    mailTestLimit(admin.adminId);
    return this.mail.test((await this.platform.me(admin.adminId)).email);
  }

  @Post('auth/login')
  @HttpCode(200)
  login(@Body() dto: PlatformLoginDto, @Ip() ip: string) {
    loginLimit(ip);
    return this.platform.login(dto);
  }

  /** Com o autenticador ligado, o login devolve um passe (challenge) e a sessão só sai aqui. */
  @Post('auth/login/code')
  @HttpCode(200)
  loginCode(@Body() dto: LoginCodeDto, @Ip() ip: string) {
    codeLimit(ip);
    return this.platform.loginCode(dto);
  }

  @Get('auth/two-factor')
  @UseGuards(PlatformAuthGuard)
  twoFactorState(@CurrentAdmin() admin: PlatformAdmin) {
    return this.twoFactor.state(admin.adminId);
  }

  @Post('auth/two-factor/start')
  @HttpCode(200)
  @UseGuards(PlatformAuthGuard)
  twoFactorStart(@CurrentAdmin() admin: PlatformAdmin, @Body() dto: PasswordDto) {
    passwordLimit(admin.adminId);
    return this.twoFactor.start(admin.adminId, dto.password);
  }

  @Post('auth/two-factor/enable')
  @HttpCode(200)
  @UseGuards(PlatformAuthGuard)
  twoFactorEnable(@CurrentAdmin() admin: PlatformAdmin, @Body() dto: CodeDto) {
    return this.twoFactor.enable(admin.adminId, dto.code);
  }

  @Post('auth/two-factor/recovery-codes')
  @HttpCode(200)
  @UseGuards(PlatformAuthGuard)
  twoFactorCodes(@CurrentAdmin() admin: PlatformAdmin, @Body() dto: CodeDto) {
    return this.twoFactor.newCodes(admin.adminId, dto.code);
  }

  @Post('auth/two-factor/disable')
  @HttpCode(204)
  @UseGuards(PlatformAuthGuard)
  twoFactorDisable(@CurrentAdmin() admin: PlatformAdmin, @Body() dto: CodeDto) {
    return this.twoFactor.disable(admin.adminId, dto.code);
  }

  @Get('auth/me')
  @UseGuards(PlatformAuthGuard)
  me(@CurrentAdmin() admin: PlatformAdmin) {
    return this.platform.me(admin.adminId);
  }

  @Get('signup-requests')
  @UseGuards(PlatformAuthGuard)
  async list(@Query('status') status?: string) {
    const valid = REQUEST_STATUSES.includes(status as never) ? status : undefined;
    const [requests, counts] = await Promise.all([this.platform.listRequests(valid), this.platform.counts()]);
    return { requests, counts };
  }

  @Get('signup-requests/:id/logo')
  @UseGuards(PlatformAuthGuard)
  logo(@Param('id', Uuid) id: string) {
    return this.platform.requestLogo(id);
  }

  @Patch('signup-requests/:id')
  @UseGuards(PlatformAuthGuard)
  update(@CurrentAdmin() admin: PlatformAdmin, @Param('id', Uuid) id: string, @Body() dto: UpdateRequestDto) {
    return this.platform.updateRequest(admin.adminId, id, dto);
  }

  @Post('signup-requests/:id/approve')
  @UseGuards(PlatformAuthGuard)
  approve(@CurrentAdmin() admin: PlatformAdmin, @Param('id', Uuid) id: string, @Body() dto: ApproveRequestDto) {
    return this.platform.approve(admin.adminId, id, dto);
  }

  @Get('tenants')
  @UseGuards(PlatformAuthGuard)
  tenants() {
    return this.platform.listTenants();
  }

  /** Novo cliente completo (empresa + dono + 1ª loja), com senha de primeiro acesso definida aqui. */
  @Post('tenants')
  @UseGuards(PlatformAuthGuard)
  createClient(@CurrentAdmin() admin: PlatformAdmin, @Body() dto: CreateClientDto) {
    return this.platform.createClient(admin, dto);
  }

  /** Entra no painel do cliente para ajudar (sessão de 2 horas, registrada). */
  @Post('tenants/:id/support-access')
  @UseGuards(PlatformAuthGuard)
  supportAccess(@CurrentAdmin() admin: PlatformAdmin, @Param('id', Uuid) id: string, @Body() dto: SupportAccessDto) {
    return this.platform.supportAccess(admin, id, dto.reason);
  }

  /** Senha provisória nova para o dono do cliente. */
  @Post('tenants/:id/reset-owner-password')
  @UseGuards(PlatformAuthGuard)
  resetOwnerPassword(@CurrentAdmin() admin: PlatformAdmin, @Param('id', Uuid) id: string) {
    return this.platform.resetOwnerPassword(admin, id);
  }

  /** E-mail e WhatsApp com que o dono entra no painel. */
  @Get('tenants/:id/owner-login')
  @UseGuards(PlatformAuthGuard)
  getOwnerLogin(@Param('id', Uuid) id: string) {
    return this.platform.getOwnerLogin(id);
  }

  /** Troca o login do dono (a senha continua a mesma). */
  @Put('tenants/:id/owner-login')
  @UseGuards(PlatformAuthGuard)
  setOwnerLogin(@CurrentAdmin() admin: PlatformAdmin, @Param('id', Uuid) id: string, @Body() dto: OwnerLoginDto) {
    return this.platform.setOwnerLogin(admin, id, dto);
  }

  @Get('tenants/:id/access-log')
  @UseGuards(PlatformAuthGuard)
  accessLog(@Param('id', Uuid) id: string) {
    return this.platform.accessLog(id);
  }

  /** Endereço do catálogo (subdomínio ou domínio próprio); o painel do cliente passa a gerar os links com ele. */
  @Put('tenants/:id/domain')
  @UseGuards(PlatformAuthGuard)
  setDomain(@Param('id', Uuid) id: string, @Body() dto: TenantDomainDto) {
    return this.platform.setTenantDomain(id, dto.domain ?? null);
  }

  /** Lojas do cliente e os apps de delivery (iFood, Quero) liberados em cada uma. */
  @Get('tenants/:id/stores')
  @UseGuards(PlatformAuthGuard)
  tenantStores(@Param('id', Uuid) id: string) {
    return this.platform.tenantStores(id);
  }

  @Put('tenants/:id/stores/:storeId/integrations')
  @UseGuards(PlatformAuthGuard)
  setStoreIntegrations(@Param('id', Uuid) id: string, @Param('storeId', Uuid) storeId: string, @Body() dto: StoreIntegrationsDto) {
    return this.platform.setStoreIntegrations(id, storeId, dto);
  }

  @Patch('tenants/:id')
  @UseGuards(PlatformAuthGuard)
  setActive(@CurrentAdmin() admin: PlatformAdmin, @Param('id', Uuid) id: string, @Body() dto: UpdateTenantDto) {
    return this.platform.setTenantActive(admin, id, dto.isActive);
  }

  /** Mensalidade por loja e de qual revenda o cliente é. */
  @Put('tenants/:id/billing')
  @UseGuards(PlatformAuthGuard)
  setBilling(@CurrentAdmin() admin: PlatformAdmin, @Param('id', Uuid) id: string, @Body() dto: TenantBillingDto) {
    return this.resellers.setBilling(admin, id, dto);
  }

  /** Valores padrão: cliente direto, mínimo e comissão da revenda. */
  @Get('settings')
  @UseGuards(PlatformAuthGuard)
  settings() {
    return this.resellers.settings();
  }

  @Put('settings')
  @UseGuards(PlatformAuthGuard)
  setSettings(@Body() dto: PlatformSettingsDto) {
    return this.resellers.setSettings(dto);
  }

  @Get('resellers')
  @UseGuards(PlatformAuthGuard)
  listResellers() {
    return this.resellers.list();
  }

  @Post('resellers')
  @UseGuards(PlatformAuthGuard)
  createReseller(@Body() dto: CreateResellerDto) {
    return this.resellers.create(dto);
  }

  @Patch('resellers/:id')
  @UseGuards(PlatformAuthGuard)
  updateReseller(@Param('id', Uuid) id: string, @Body() dto: UpdateResellerDto) {
    return this.resellers.update(id, dto);
  }

  @Post('resellers/:id/reset-password')
  @UseGuards(PlatformAuthGuard)
  resetResellerPassword(@Param('id', Uuid) id: string) {
    return this.resellers.resetPassword(id);
  }
}

@Module({ controllers: [PublicSignupController, PlatformController, ResellerLoginController, ResellerController], providers: [PlatformService, TwoFactorService, ResellersService] })
export class PlatformModule {}
