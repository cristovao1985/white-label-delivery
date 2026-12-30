import { Body, Controller, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { PlatformAuthGuard } from '../platform/platform-auth.guard';
import { BillingAccountDto, CreateInvoiceDto, MarkPaidDto, PayerDto } from './billing.dto';
import { BillingService } from './billing.service';
import { CalebePayClient } from './calebepay.client';

const Uuid = new ParseUUIDPipe();

/** Mensalidade da plataforma, vista pelo dono do negócio. */
@Controller('billing')
@UseGuards(JwtAuthGuard)
@Roles('owner')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  view(@CurrentUser() user: AuthUser) {
    return this.billing.tenantView(user.tenantId);
  }

  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.billing.tenantStatus(user.tenantId);
  }

  @Put('payer')
  setPayer(@CurrentUser() user: AuthUser, @Body() dto: PayerDto) {
    return this.billing.setPayer(user.tenantId, dto);
  }

  @Post('invoices/:id/link')
  @HttpCode(200)
  link(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.billing.paymentLink(id, user.tenantId);
  }
}

@Controller('platform/billing')
@UseGuards(PlatformAuthGuard)
export class PlatformBillingController {
  constructor(private readonly billing: BillingService) {}

  @Get()
  overview() {
    return this.billing.overview();
  }

  @Put('tenants/:id')
  setAccount(@Param('id', Uuid) id: string, @Body() dto: BillingAccountDto) {
    return this.billing.setAccount(id, dto);
  }

  @Get('tenants/:id/payer')
  payer(@Param('id', Uuid) id: string) {
    return this.billing.payer(id);
  }

  @Put('tenants/:id/payer')
  async setPayer(@Param('id', Uuid) id: string, @Body() dto: PayerDto) {
    await this.billing.payer(id); // cliente existe?
    return this.billing.setPayer(id, dto);
  }

  @Post('tenants/:id/invoices')
  create(@Param('id', Uuid) id: string, @Body() dto: CreateInvoiceDto) {
    return this.billing.createInvoice(id, dto);
  }

  @Post('invoices/:id/link')
  @HttpCode(200)
  link(@Param('id', Uuid) id: string) {
    return this.billing.paymentLink(id);
  }

  @Post('invoices/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', Uuid) id: string) {
    return this.billing.cancel(id);
  }

  @Post('invoices/:id/mark-paid')
  @HttpCode(200)
  markPaid(@Param('id', Uuid) id: string, @Body() dto: MarkPaidDto) {
    return this.billing.markPaid(id, dto);
  }

  @Post('invoices/:id/reopen')
  @HttpCode(200)
  reopen(@Param('id', Uuid) id: string) {
    return this.billing.reopen(id);
  }
}

/** Avisos do Calebe Pay (sem login: vale a assinatura). */
@Controller('public/billing/calebepay')
export class CalebePayWebhookController {
  constructor(private readonly billing: BillingService) {}

  @Post()
  @HttpCode(200)
  async event(@Req() req: RawBodyRequest<Request>, @Headers('calebe-signature') signature?: string) {
    await this.billing.webhook(req.rawBody, signature);
    return { ok: true };
  }
}

@Module({ controllers: [BillingController, PlatformBillingController, CalebePayWebhookController], providers: [BillingService, CalebePayClient] })
export class BillingModule {}
