import { Body, Controller, Delete, Get, Headers, HttpCode, Ip, Module, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsISO8601, IsLatitude, IsLongitude, IsNumber, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { CourierCallsModule } from '../courier-calls/courier-calls.module';
import { CourierCallsService } from '../courier-calls/courier-calls.service';
import { PushModule, PushService } from '../push/push.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { limiter } from '../common/rate-limit';
import { DeliveriesModule } from '../deliveries/deliveries.module';
import { CourierAppService, VEHICLES, type Vehicle } from './courier-app.service';

const Uuid = new ParseUUIDPipe();
// tentativas de PIN/código: por IP e por WhatsApp
const ipLimit = limiter(30, 15 * 60_000);
const phoneLimit = limiter(8, 15 * 60_000);
const codeLimit = limiter(20, 15 * 60_000);

class PhoneDto {
  @Matches(/^[\d\s()+-]{10,20}$/, { message: 'WhatsApp inválido' }) phone: string;
}
class LoginDto extends PhoneDto {
  @Matches(/^\d{6}$/, { message: 'O PIN tem 6 números' }) pin: string;
}
class VehicleDto {
  @IsIn(VEHICLES, { message: 'Escolha o veículo' }) vehicle: Vehicle;
  @IsOptional() @IsString() @MaxLength(10) vehiclePlate?: string | null;
  @IsOptional() @IsString() @MaxLength(40) vehicleModel?: string | null;
  @IsOptional() @IsString() @MaxLength(20) vehicleColor?: string | null;
}
class SignupDto extends VehicleDto {
  @Matches(/^[\d\s()+-]{10,20}$/, { message: 'WhatsApp inválido' }) phone: string;
  @Matches(/^\d{6}$/, { message: 'O PIN tem 6 números' }) pin: string;
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsString() @Length(6, 12) code: string;
}
class ResetPinDto extends LoginDto {
  @IsString() @Length(6, 12) resetCode: string;
}
class CodeDto {
  @IsString() @Length(6, 12) code: string;
}
class StatementQuery {
  @IsISO8601({ strict: true }) from: string;
  @IsISO8601({ strict: true }) to: string;
}
class ApproveDto {
  @IsUUID() courierId: string;
}
class ArriveDto {
  @IsLatitude() lat: number;
  @IsLongitude() lng: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100_000) accuracyM?: number | null;
}
class AnswerDto {
  @IsBoolean() accept: boolean;
}
class PushKeys {
  @IsString() @MaxLength(200) p256dh: string;
  @IsString() @MaxLength(100) auth: string;
}
class CourierPushDto {
  @IsString() @MaxLength(1000) @Matches(/^https:\/\//) endpoint: string;
  @IsObject() @ValidateNested() @Type(() => PushKeys) keys: PushKeys;
}
class EndpointDto {
  @IsString() @MaxLength(1000) endpoint: string;
}
class AccessDto {
  @IsBoolean() active: boolean;
}

/** App do entregador (PWA /entregador): conta própria, fora do login das lojas. */
@Controller('courier-app')
export class CourierAppController {
  constructor(
    private readonly app: CourierAppService,
    private readonly calls: CourierCallsService,
    private readonly push: PushService,
  ) {}

  /** Fila, rota e chamada aberta em cada loja (o app confere a cada poucos segundos). */
  @Get('work')
  async work(@Headers('authorization') auth: string) {
    const acc = await this.app.accountFromToken(auth);
    return this.calls.work(acc.id);
  }

  @Post('stores/:tenantId/arrive')
  @HttpCode(200)
  async arrive(@Headers('authorization') auth: string, @Param('tenantId', Uuid) tenantId: string, @Body() dto: ArriveDto) {
    const acc = await this.app.accountFromToken(auth);
    codeLimit(acc.id);
    return this.calls.arrive(acc.id, tenantId, dto);
  }

  @Post('stores/:tenantId/leave')
  @HttpCode(200)
  async leave(@Headers('authorization') auth: string, @Param('tenantId', Uuid) tenantId: string) {
    const acc = await this.app.accountFromToken(auth);
    return this.calls.leave(acc.id, tenantId);
  }

  @Post('stores/:tenantId/calls/:id/answer')
  @HttpCode(200)
  async answer(@Headers('authorization') auth: string, @Param('tenantId', Uuid) tenantId: string, @Param('id', Uuid) id: string, @Body() dto: AnswerDto) {
    const acc = await this.app.accountFromToken(auth);
    return this.calls.answer(acc.id, tenantId, id, dto.accept);
  }

  /** Este celular passa a receber as chamadas. */
  @Post('push')
  @HttpCode(204)
  async subscribePush(@Headers('authorization') auth: string, @Body() dto: CourierPushDto) {
    const acc = await this.app.accountFromToken(auth);
    codeLimit(acc.id);
    await this.push.subscribeCourier(acc.id, dto);
  }

  @Delete('push')
  @HttpCode(204)
  async unsubscribePush(@Headers('authorization') auth: string, @Body() dto: EndpointDto) {
    const acc = await this.app.accountFromToken(auth);
    await this.push.unsubscribeCourier(acc.id, dto.endpoint);
  }

  @Post('signup')
  signup(@Body() dto: SignupDto, @Ip() ip: string) {
    ipLimit(ip);
    return this.app.signup(dto);
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Ip() ip: string) {
    ipLimit(ip);
    phoneLimit(dto.phone.replace(/\D/g, '').slice(-8));
    return this.app.login(dto);
  }

  @Post('reset-pin')
  @HttpCode(200)
  resetPin(@Body() dto: ResetPinDto, @Ip() ip: string) {
    ipLimit(ip);
    phoneLimit(dto.phone.replace(/\D/g, '').slice(-8));
    return this.app.resetPin(dto);
  }

  @Get('me')
  async me(@Headers('authorization') auth: string) {
    const acc = await this.app.accountFromToken(auth);
    return this.app.me(acc.id);
  }

  @Put('me/vehicle')
  async setVehicle(@Headers('authorization') auth: string, @Body() dto: VehicleDto) {
    const acc = await this.app.accountFromToken(auth);
    return this.app.setVehicle(acc.id, dto);
  }

  @Post('stores')
  async addStore(@Headers('authorization') auth: string, @Body() dto: CodeDto) {
    const acc = await this.app.accountFromToken(auth);
    codeLimit(acc.id);
    return this.app.addStore(acc.id, dto.code);
  }

  @Get('stores/:tenantId/statement')
  async statement(@Headers('authorization') auth: string, @Param('tenantId', Uuid) tenantId: string, @Query() q: StatementQuery) {
    const acc = await this.app.accountFromToken(auth);
    return this.app.statement(acc.id, tenantId, q.from, q.to);
  }
}

/** Painel: código do app, aprovações e acesso de cada entregador. */
@Controller('couriers/app')
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager')
export class CourierAppStoreController {
  constructor(private readonly app: CourierAppService) {}

  @Get()
  overview(@CurrentUser() user: AuthUser) {
    return this.app.storeOverview(user);
  }

  @Post('code')
  rotate(@CurrentUser() user: AuthUser) {
    return this.app.rotateCode(user);
  }

  @Post('links/:id/approve')
  @HttpCode(200)
  approve(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: ApproveDto) {
    return this.app.approve(user, id, dto.courierId);
  }

  @Post('links/:id/reject')
  @HttpCode(200)
  reject(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.app.reject(user, id);
  }

  @Put('links/:id/access')
  access(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: AccessDto) {
    return this.app.setAccess(user, id, dto.active);
  }

  @Post('links/:id/pin-reset')
  @HttpCode(200)
  pinReset(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.app.pinReset(user, id);
  }
}

@Module({
  imports: [DeliveriesModule, CourierCallsModule, PushModule],
  controllers: [CourierAppController, CourierAppStoreController],
  providers: [CourierAppService],
})
export class CourierAppModule {}
