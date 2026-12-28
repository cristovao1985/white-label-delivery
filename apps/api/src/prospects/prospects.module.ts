import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { PlatformAuthGuard } from '../platform/platform-auth.guard';
import { CreateProspectDto, SearchProspectsDto, UpdateProspectDto } from './prospects.dto';
import { ProspectsService } from './prospects.service';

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

@Module({ controllers: [ProspectsController], providers: [ProspectsService] })
export class ProspectsModule {}
