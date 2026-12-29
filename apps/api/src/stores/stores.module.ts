import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles, ForKitchen } from '../common/auth-user';
import {
  AddNeighborhoodsDto,
  CreateNeighborhoodDto,
  CreateStoreDto,
  PauseDto,
  SetNeighborhoodsFeeDto,
  SetOpeningHoursDto,
  SpecialHourDto,
  UpdateNeighborhoodDto,
  UpdateStoreDto,
} from './stores.dto';
import { ResumeStoresService } from './resume-stores.service';
import { StoresService } from './stores.service';

const Uuid = new ParseUUIDPipe();

@Controller('stores')
@UseGuards(JwtAuthGuard)
export class StoresController {
  constructor(private readonly stores: StoresService) {}

  @Get()
  @ForKitchen()
  list(@CurrentUser() user: AuthUser) {
    return this.stores.list(user);
  }

  @Post()
  @Roles('owner', 'manager')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateStoreDto) {
    return this.stores.create(user, dto);
  }

  @Get(':id')
  @Roles('owner', 'manager', 'attendant', 'counter')
  get(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.stores.get(user, id);
  }

  @Patch(':id')
  @Roles('owner', 'manager')
  update(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: UpdateStoreDto) {
    return this.stores.update(user, id, dto);
  }

  /** Pausar/retomar pedidos rapidamente: atendente também pode. */
  @Put(':id/paused')
  setPaused(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: PauseDto) {
    return this.stores.setPaused(user, id, dto.isPaused, dto.minutes);
  }

  @Put(':id/opening-hours')
  @Roles('owner', 'manager')
  setOpeningHours(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SetOpeningHoursDto) {
    return this.stores.setOpeningHours(user, id, dto.hours);
  }

  @Put(':id/special-hours')
  @Roles('owner', 'manager')
  upsertSpecialHour(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SpecialHourDto) {
    return this.stores.upsertSpecialHour(user, id, dto);
  }

  @Delete(':id/special-hours/:date')
  @Roles('owner', 'manager')
  @HttpCode(204)
  deleteSpecialHour(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Param('date') date: string) {
    return this.stores.deleteSpecialHour(user, id, date);
  }

  @Get(':id/neighborhoods')
  @Roles('owner', 'manager', 'attendant', 'counter')
  listNeighborhoods(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.stores.listNeighborhoods(user, id);
  }

  @Post(':id/neighborhoods')
  @Roles('owner', 'manager')
  createNeighborhood(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: CreateNeighborhoodDto) {
    return this.stores.createNeighborhood(user, id, dto);
  }

  @Post(':id/neighborhoods/batch')
  @Roles('owner', 'manager')
  addNeighborhoods(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: AddNeighborhoodsDto) {
    return this.stores.addNeighborhoods(user, id, dto);
  }

  @Put(':id/neighborhoods/batch')
  @Roles('owner', 'manager')
  setNeighborhoodsFee(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: SetNeighborhoodsFeeDto) {
    return this.stores.setNeighborhoodsFee(user, id, dto);
  }

  @Patch(':id/neighborhoods/:nid')
  @Roles('owner', 'manager')
  updateNeighborhood(
    @CurrentUser() user: AuthUser,
    @Param('id', Uuid) id: string,
    @Param('nid', Uuid) nid: string,
    @Body() dto: UpdateNeighborhoodDto,
  ) {
    return this.stores.updateNeighborhood(user, id, nid, dto);
  }

  @Delete(':id/neighborhoods/:nid')
  @Roles('owner', 'manager')
  @HttpCode(204)
  deleteNeighborhood(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Param('nid', Uuid) nid: string) {
    return this.stores.deleteNeighborhood(user, id, nid);
  }
}

@Module({ controllers: [StoresController], providers: [StoresService, ResumeStoresService], exports: [StoresService] })
export class StoresModule {}
