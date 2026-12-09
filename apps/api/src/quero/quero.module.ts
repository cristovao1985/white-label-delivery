import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import type { QueroEnvironment } from './quero.client';
import { QueroService } from './quero.service';

const Uuid = new ParseUUIDPipe();

class QueroConfigDto {
  @IsIn(['stage', 'production']) environment: QueroEnvironment;
  @Matches(/^\s*[0-9a-fA-F]{24}\s*$/, { message: 'O placeId tem 24 letras e números (fornecido pela Quero)' }) placeId: string;
  @IsOptional() @IsString() @MaxLength(200) token?: string;
  @IsBoolean() isActive: boolean;
  @IsBoolean() autoAccept: boolean;
}

/** Painel: integração da loja com o Quero Delivery. */
@Controller()
@UseGuards(JwtAuthGuard)
export class QueroController {
  constructor(private readonly quero: QueroService) {}

  @Get('stores/:storeId/integrations/quero')
  @Roles('owner', 'manager')
  get(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.quero.getConfig(user, storeId);
  }

  @Put('stores/:storeId/integrations/quero')
  @Roles('owner', 'manager')
  save(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: QueroConfigDto) {
    return this.quero.saveConfig(user, storeId, dto);
  }

  @Get('stores/:storeId/integrations/quero/menu')
  @Roles('owner', 'manager')
  menu(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.quero.getMenu(user, storeId);
  }

  @Post('orders/:id/quero-sync')
  @Roles('owner', 'manager', 'attendant')
  @HttpCode(200)
  retry(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.quero.retryOrder(user, id);
  }
}

@Module({
  controllers: [QueroController],
  providers: [QueroService],
  exports: [QueroService],
})
export class QueroModule {}
