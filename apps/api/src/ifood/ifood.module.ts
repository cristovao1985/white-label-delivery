import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { IfoodService } from './ifood.service';

const Uuid = new ParseUUIDPipe();

class IfoodConfigDto {
  @Matches(/^\s*[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\s*$/, {
    message: 'Use o ID da loja no formato longo (com traços), que aparece no Portal do Parceiro do iFood',
  })
  merchantId: string;
  @IsBoolean() isActive: boolean;
  @IsBoolean() autoAccept: boolean;
}

class DisputeDto {
  @IsBoolean() accept: boolean;
  @IsOptional() @IsString() @MaxLength(250) reason?: string;
}

/** Painel: integração da loja com o iFood. */
@Controller()
@UseGuards(JwtAuthGuard)
export class IfoodController {
  constructor(private readonly ifood: IfoodService) {}

  @Get('stores/:storeId/integrations/ifood')
  @Roles('owner', 'manager')
  get(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.ifood.getConfig(user, storeId);
  }

  @Put('stores/:storeId/integrations/ifood')
  @Roles('owner', 'manager')
  save(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: IfoodConfigDto) {
    return this.ifood.saveConfig(user, storeId, dto);
  }

  @Get('stores/:storeId/integrations/ifood/menu')
  @Roles('owner', 'manager')
  menu(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.ifood.getMenu(user, storeId);
  }

  @Post('orders/:id/ifood-sync')
  @Roles('owner', 'manager', 'attendant')
  @HttpCode(200)
  retry(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.ifood.retryOrder(user, id);
  }

  @Post('orders/:id/ifood-dispute')
  @Roles('owner', 'manager', 'attendant')
  @HttpCode(200)
  dispute(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: DisputeDto) {
    return this.ifood.answerDispute(user, id, dto.accept, dto.reason);
  }
}

@Module({
  controllers: [IfoodController],
  providers: [IfoodService],
  exports: [IfoodService],
})
export class IfoodModule {}
