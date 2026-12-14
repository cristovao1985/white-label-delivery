import { Body, Controller, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Req, UseGuards, type RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { NinetyNineService } from './ninety-nine.service';

const Uuid = new ParseUUIDPipe();

class NinetyNineConfigDto {
  @IsBoolean() isActive: boolean;
  @IsBoolean() autoAccept: boolean;
}

class CancelApplyDto {
  @IsBoolean() accept: boolean;
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

/** Avisos da 99Food (pedido novo, cancelado, concluído...). Público: a assinatura é conferida no serviço. */
@Controller('integrations/99food')
export class NinetyNineWebhookController {
  constructor(private readonly ninetyNine: NinetyNineService) {}

  @Post('webhook')
  @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('didi-header-sign') sign?: string) {
    return this.ninetyNine.handleWebhook(req.rawBody, sign);
  }
}

/** Painel: integração da loja com a 99Food. */
@Controller()
@UseGuards(JwtAuthGuard)
export class NinetyNineController {
  constructor(private readonly ninetyNine: NinetyNineService) {}

  @Get('stores/:storeId/integrations/99food')
  @Roles('owner', 'manager')
  get(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.ninetyNine.getConfig(user, storeId);
  }

  @Put('stores/:storeId/integrations/99food')
  @Roles('owner', 'manager')
  save(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: NinetyNineConfigDto) {
    return this.ninetyNine.saveConfig(user, storeId, dto);
  }

  @Get('stores/:storeId/integrations/99food/menu')
  @Roles('owner', 'manager')
  menu(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.ninetyNine.getMenu(user, storeId);
  }

  @Post('orders/:id/99food-sync')
  @Roles('owner', 'manager', 'attendant')
  @HttpCode(200)
  retry(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.ninetyNine.retryOrder(user, id);
  }

  @Post('orders/:id/99food-cancel-apply')
  @Roles('owner', 'manager', 'attendant')
  @HttpCode(200)
  cancelApply(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: CancelApplyDto) {
    return this.ninetyNine.answerCancelApply(user, id, dto.accept, dto.reason);
  }
}

@Module({
  controllers: [NinetyNineWebhookController, NinetyNineController],
  providers: [NinetyNineService],
  exports: [NinetyNineService],
})
export class NinetyNineModule {}
