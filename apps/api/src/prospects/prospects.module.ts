import { Body, Controller, Get, HttpCode, Ip, Module, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { limiter } from '../common/rate-limit';
import { PlatformAuthGuard } from '../platform/platform-auth.guard';
import { CreateProspectDto, SearchProspectsDto, SuggestStoreDto, UpdateProspectDto } from './prospects.dto';
import { ProspectsService } from './prospects.service';

const suggestLimit = limiter(20, 60 * 60 * 1000); // 20 indicações por hora por IP

/** Página "Indicar uma loja" do site (sem login). */
@Controller('public/store-suggestions')
export class PublicSuggestionsController {
  constructor(private readonly prospects: ProspectsService) {}

  @Post()
  @HttpCode(201)
  suggest(@Body() dto: SuggestStoreDto, @Ip() ip: string) {
    suggestLimit(ip);
    return this.prospects.suggest(dto);
  }
}

/** Prospecção: lojas da cidade para oferecer a plataforma (só o super admin). */
@Controller('platform/prospects')
@UseGuards(PlatformAuthGuard)
export class ProspectsController {
  constructor(private readonly prospects: ProspectsService) {}

  @Get()
  list() {
    return this.prospects.list();
  }

  @Get('account')
  account() {
    return this.prospects.account();
  }

  @Post('search')
  @HttpCode(200)
  search(@Body() dto: SearchProspectsDto) {
    return this.prospects.search(dto);
  }

  @Post()
  create(@Body() dto: CreateProspectDto) {
    return this.prospects.create(dto);
  }

  @Patch(':id')
  update(@Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateProspectDto) {
    return this.prospects.update(id, dto);
  }
}

@Module({ controllers: [PublicSuggestionsController, ProspectsController], providers: [ProspectsService] })
export class ProspectsModule {}
