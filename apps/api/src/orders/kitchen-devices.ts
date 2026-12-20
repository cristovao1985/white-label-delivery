import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  createParamDecorator,
  Delete,
  ExecutionContext,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Injectable,
  MessageEvent,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  Sse,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { CatalogService } from '../catalog/catalog.service';
import { CartItemDto } from '../catalog/catalog.dto';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { interval, map, merge, Observable } from 'rxjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { assertModuleEnabled } from '../common/integration-access';
import { DatabaseService } from '../db/database.service';
import { KitchenService, KITCHEN_STATIONS } from './kitchen.service';
import { OrderEventsService } from './order-events.service';

/**
 * Aparelhos do monitor da cozinha (TV, tablet), conectados por código:
 *   1. o aparelho abre /monitor e pede um código (POST /kds/pair);
 *   2. o dono ou gerente digita o código no painel e escolhe nome, loja e tela;
 *   3. o aparelho, que fica consultando (GET /kds/pair/:id), recebe o acesso dele uma única vez.
 * O acesso ("Device <id>.<segredo>") só abre o monitor daquela loja e some ao desconectar no painel.
 */

export const DEVICE_STATIONS = ['all', ...KITCHEN_STATIONS] as const;
export const DEVICE_KINDS = ['kitchen', 'totem', 'tv'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];
/** recurso da plataforma que libera cada tipo de tela */
const KIND_MODULE: Record<DeviceKind, 'kds' | 'totem' | 'tv'> = { kitchen: 'kds', totem: 'totem', tv: 'tv' };
const ROTATIONS = [0, 90, 270];
export type DeviceStation = (typeof DEVICE_STATIONS)[number];

const CODE_MINUTES = 10;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export interface KitchenDevice {
  id: string;
  tenantId: string;
  storeId: string;
  name: string;
  station: DeviceStation;
  kind: DeviceKind;
  rotation: number;
  showReady: boolean;
}

/** Contexto do aparelho nas consultas: cliente e loja dele, sem usuário (o histórico fica "sistema"). */
export const asUser = (d: KitchenDevice): AuthUser => ({ userId: '', tenantId: d.tenantId, role: 'kitchen', storeIds: [d.storeId] });

// ---------------------------------------------------------------- limite de pedidos de código por IP
const hits = new Map<string, number[]>();
function limit(ip: string) {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  if (list.length >= 30) throw new HttpException('Muitas tentativas. Espere alguns minutos.', HttpStatus.TOO_MANY_REQUESTS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
}

@Injectable()
export class KitchenDevicesService {
  constructor(private readonly database: DatabaseService) {}

  get db() {
    return this.database.db;
  }

  // ------------------------------------------------------------ aparelho
  async startPairing(ip: string) {
    limit(ip);
    await this.db.deleteFrom('kitchenPairings').where('expiresAt', '<', new Date(Date.now() - 60 * 60_000)).execute();
    const pollToken = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
    for (let i = 0; i < 8; i++) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const taken = await this.db
        .selectFrom('kitchenPairings')
        .select('id')
        .where('code', '=', code)
        .where('deviceId', 'is', null)
        .executeTakeFirst();
      if (taken) {
        // código vencido não aprovado: libera o número
        await this.db.deleteFrom('kitchenPairings').where('id', '=', taken.id).where('expiresAt', '<', new Date()).execute();
        continue;
      }
      const row = await this.db
        .insertInto('kitchenPairings')
        .values({ code, pollHash: sha(pollToken), expiresAt })
        .returning('id')
        .executeTakeFirstOrThrow();
      return { id: row.id, code, pollToken, expiresAt };
    }
    throw new HttpException('Tente de novo em instantes', HttpStatus.SERVICE_UNAVAILABLE);
  }

  async pairingStatus(id: string, pollToken: string) {
    const row = await this.db.selectFrom('kitchenPairings').selectAll().where('id', '=', id).executeTakeFirst();
    if (!row || !pollToken || !sameHash(row.pollHash, sha(pollToken))) throw new NotFoundException('Código não encontrado');
    if (row.deviceId && row.deviceToken) {
      // entrega o acesso uma única vez
      await this.db.updateTable('kitchenPairings').set({ deviceToken: null }).where('id', '=', id).execute();
      const d = await this.db.selectFrom('kitchenDevices').select('kind').where('id', '=', row.deviceId).executeTakeFirst();
      return { status: 'approved' as const, token: row.deviceToken, kind: (d?.kind ?? 'kitchen') as DeviceKind };
    }
    if (row.deviceId) return { status: 'used' as const };
    if (new Date(row.expiresAt) < new Date()) return { status: 'expired' as const };
    return { status: 'pending' as const };
  }

  /** Confere o acesso do aparelho ("Device <id>.<segredo>"). */
  async authenticate(header: string | undefined): Promise<KitchenDevice> {
    const [type, token] = String(header ?? '').split(' ');
    const [id, secret] = String(token ?? '').split('.');
    if (type !== 'Device' || !id || !secret || !/^[0-9a-f-]{36}$/.test(id)) throw new UnauthorizedException('Aparelho não conectado');
    const d = await this.db
      .selectFrom('kitchenDevices')
      .select(['id', 'tenantId', 'storeId', 'name', 'station', 'kind', 'rotation', 'showReady', 'secretHash', 'lastSeenAt'])
      .where('id', '=', id)
      .where('revokedAt', 'is', null)
      .executeTakeFirst();
    if (!d || !sameHash(d.secretHash, sha(secret))) throw new UnauthorizedException('Aparelho desconectado');
    if (!d.lastSeenAt || Date.now() - new Date(d.lastSeenAt).getTime() > 60_000) {
      await this.db.updateTable('kitchenDevices').set({ lastSeenAt: new Date() }).where('id', '=', id).execute();
    }
    return { id: d.id, tenantId: d.tenantId, storeId: d.storeId, name: d.name, station: d.station as DeviceStation, kind: d.kind as DeviceKind, rotation: d.rotation, showReady: d.showReady };
  }

  async describe(d: KitchenDevice) {
    const store = await this.database.withTenant(asUser(d), (trx) =>
      trx.selectFrom('stores').select(['name', 'alertSound']).where('id', '=', d.storeId).executeTakeFirst(),
    );
    return { id: d.id, name: d.name, station: d.station, storeId: d.storeId, storeName: store?.name ?? '', alertSound: store?.alertSound ?? 'chime' };
  }

  // ------------------------------------------------------------ painel (dono e gerente)
  private async assertStore(user: AuthUser, storeId: string) {
    const store = await this.database.withTenant(user, (trx) => trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst());
    if (!store) throw new NotFoundException('Loja não encontrada');
  }

  async list(user: AuthUser, storeId: string) {
    await this.assertStore(user, storeId);
    return this.db
      .selectFrom('kitchenDevices')
      .select(['id', 'name', 'station', 'kind', 'rotation', 'showReady', 'createdAt', 'lastSeenAt'])
      .where('tenantId', '=', user.tenantId)
      .where('storeId', '=', storeId)
      .where('revokedAt', 'is', null)
      .orderBy('createdAt')
      .execute();
  }

  async approve(user: AuthUser, storeId: string, dto: { code: string; name: string; station?: DeviceStation; kind?: DeviceKind; rotation?: number }) {
    await this.assertStore(user, storeId);
    await assertModuleEnabled(this.db, storeId, KIND_MODULE[dto.kind ?? 'kitchen']);
    const pairing = await this.db
      .selectFrom('kitchenPairings')
      .select(['id'])
      .where('code', '=', dto.code.replace(/\D/g, ''))
      .where('deviceId', 'is', null)
      .where('expiresAt', '>', new Date())
      .executeTakeFirst();
    if (!pairing) throw new BadRequestException('Código não encontrado ou vencido. Confira o número na tela do aparelho.');
    const secret = randomBytes(32).toString('base64url');
    return this.db.transaction().execute(async (trx) => {
      const device = await trx
        .insertInto('kitchenDevices')
        .values({
          tenantId: user.tenantId,
          storeId,
          name: dto.name.trim(),
          kind: dto.kind ?? 'kitchen',
          rotation: dto.kind === 'tv' ? (dto.rotation ?? 0) : 0,
          station: dto.kind === 'totem' || dto.kind === 'tv' ? 'all' : (dto.station ?? 'kitchen'),
          secretHash: sha(secret),
          createdBy: user.userId || null,
        })
        .returning(['id', 'name', 'station', 'kind', 'rotation', 'showReady', 'createdAt', 'lastSeenAt'])
        .executeTakeFirstOrThrow();
      const used = await trx
        .updateTable('kitchenPairings')
        .set({ deviceId: device.id, deviceToken: `${device.id}.${secret}` })
        .where('id', '=', pairing.id)
        .where('deviceId', 'is', null)
        .executeTakeFirst();
      if (!used.numUpdatedRows) throw new BadRequestException('Este código já foi usado');
      return device;
    });
  }

  private async own(user: AuthUser, id: string) {
    const d = await this.db
      .selectFrom('kitchenDevices')
      .select(['id', 'storeId'])
      .where('id', '=', id)
      .where('tenantId', '=', user.tenantId)
      .where('revokedAt', 'is', null)
      .executeTakeFirst();
    if (!d) throw new NotFoundException('Aparelho não encontrado');
    await this.assertStore(user, d.storeId);
  }

  async update(user: AuthUser, id: string, dto: { name?: string; station?: DeviceStation; rotation?: number; showReady?: boolean }) {
    await this.own(user, id);
    return this.db
      .updateTable('kitchenDevices')
      .set({ ...(dto.name?.trim() ? { name: dto.name.trim() } : {}), ...(dto.station ? { station: dto.station } : {}), ...(dto.rotation !== undefined ? { rotation: dto.rotation } : {}), ...(dto.showReady !== undefined ? { showReady: dto.showReady } : {}) })
      .where('id', '=', id)
      .returning(['id', 'name', 'station', 'kind', 'rotation', 'showReady', 'createdAt', 'lastSeenAt'])
      .executeTakeFirstOrThrow();
  }

  async revoke(user: AuthUser, id: string) {
    await this.own(user, id);
    await this.db.updateTable('kitchenDevices').set({ revokedAt: new Date() }).where('id', '=', id).execute();
    return { ok: true };
  }
}

// ---------------------------------------------------------------- acesso do aparelho
@Injectable()
export class DeviceGuard implements CanActivate {
  constructor(private readonly devices: KitchenDevicesService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const device = await this.devices.authenticate(req.headers.authorization);
    // tela da cozinha só abre o monitor; totem só abre o cardápio; TV só abre a programação
    const path = String(req.path ?? req.url ?? '');
    const want: DeviceKind = path.includes('/kds/kiosk') ? 'totem' : path.includes('/kds/tv') ? 'tv' : 'kitchen';
    if (device.kind !== want) throw new UnauthorizedException('Esta tela é de outro tipo');
    // recurso liberado pela plataforma para a loja (bloqueado: a tela continua conectada, mas não abre)
    await assertModuleEnabled(this.devices.db, device.storeId, KIND_MODULE[device.kind]);
    req.device = device;
    return true;
  }
}
export const CurrentDevice = createParamDecorator((_: unknown, ctx: ExecutionContext): KitchenDevice => ctx.switchToHttp().getRequest().device);

class DeviceMarkDto {
  @IsBoolean() done: boolean;
}

class ApproveDto {
  @Matches(/^\d{3}\s?\d{3}$/, { message: 'O código tem 6 números' }) code: string;
  @IsString() @MinLength(1) @MaxLength(40) name: string;
  @IsOptional() @IsIn(DEVICE_STATIONS) station?: DeviceStation;
  @IsOptional() @IsIn(DEVICE_KINDS) kind?: DeviceKind;
  /** TV em pé: graus para girar a imagem */
  @IsOptional() @IsIn(ROTATIONS) rotation?: number;
}

class KioskCustomerDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @Matches(/^[\d\s()+-]{10,20}$/, { message: 'Telefone inválido' }) phone?: string;
}

/** Pedido do totem: comer aqui ou levar, pagamento no caixa. */
class KioskOrderDto {
  @IsIn(['pickup', 'dine_in']) type: 'pickup' | 'dine_in';
  @ValidateNested() @Type(() => KioskCustomerDto) customer: KioskCustomerDto;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CartItemDto) items: CartItemDto[];
  @IsOptional() @IsInt() @Min(0) expectedTotalCents?: number;
}

class UpdateDeviceDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(40) name?: string;
  @IsOptional() @IsIn(DEVICE_STATIONS) station?: DeviceStation;
  @IsOptional() @IsIn(ROTATIONS) rotation?: number;
  @IsOptional() @IsBoolean() showReady?: boolean;
}

const Uuid = new ParseUUIDPipe();

/** Rotas do aparelho (TV/tablet da cozinha): pedir código e, conectado, o monitor da loja dele. */
@Controller('kds')
export class KdsDeviceController {
  constructor(
    private readonly devices: KitchenDevicesService,
    private readonly kitchen: KitchenService,
    private readonly events: OrderEventsService,
  ) {}

  @Post('pair')
  pair(@Req() req: { ip?: string; headers: Record<string, string | undefined> }) {
    const ip = String(req.headers['x-forwarded-for'] ?? req.ip ?? '').split(',')[0].trim();
    return this.devices.startPairing(ip);
  }

  @Get('pair/:id')
  pairStatus(@Param('id', Uuid) id: string, @Headers('x-poll-token') pollToken?: string) {
    return this.devices.pairingStatus(id, pollToken ?? '');
  }

  @Get('orders')
  @UseGuards(DeviceGuard)
  async orders(@CurrentDevice() d: KitchenDevice) {
    const [device, orders] = await Promise.all([this.devices.describe(d), this.kitchen.list(asUser(d), d.storeId)]);
    return { device, orders };
  }

  @Put('orders/:id')
  @UseGuards(DeviceGuard)
  mark(@CurrentDevice() d: KitchenDevice, @Param('id', Uuid) id: string, @Body() dto: DeviceMarkDto) {
    return this.kitchen.mark(asUser(d), id, d.station, dto.done, d.id);
  }

  @Sse('stream')
  @UseGuards(DeviceGuard)
  stream(@CurrentDevice() d: KitchenDevice): Observable<MessageEvent> {
    return merge(
      this.events.forStore(d.tenantId, d.storeId).pipe(map(({ tenantId: _t, storeId: _s, ...e }) => ({ type: 'order', data: e }) as MessageEvent)),
      interval(25_000).pipe(map(() => ({ type: 'ping', data: { t: Date.now() } }) as MessageEvent)),
    );
  }
}

// ---------------------------------------------------------------- totem
const kioskHits = new Map<string, number[]>();
function kioskLimit(deviceId: string) {
  const now = Date.now();
  const list = (kioskHits.get(deviceId) ?? []).filter((t) => now - t < 10 * 60_000);
  if (list.length >= 40) throw new HttpException('Muitos pedidos seguidos neste totem. Chame um atendente.', HttpStatus.TOO_MANY_REQUESTS);
  list.push(now);
  kioskHits.set(deviceId, list);
}

/** Rotas do totem: o cardápio da loja dele e o pedido (pelo mesmo fluxo do cardápio online). */
@Controller('kds/kiosk')
@UseGuards(DeviceGuard)
export class KioskController {
  constructor(
    private readonly database: DatabaseService,
    private readonly catalog: CatalogService,
  ) {}

  private async keys(d: KitchenDevice) {
    // a loja tem RLS: consulta no contexto do cliente do aparelho
    const row = await this.database.withTenant({ tenantId: d.tenantId }, (trx) =>
      trx
        .selectFrom('stores as s')
        .innerJoin('tenants as t', 't.id', 's.tenantId')
        .select(['t.slug as tenant', 's.slug as store', 's.name as storeName'])
        .where('s.id', '=', d.storeId)
        .where('t.id', '=', d.tenantId)
        .executeTakeFirst(),
    );
    if (!row) throw new NotFoundException('Loja não encontrada');
    return row;
  }

  @Get()
  async menu(@CurrentDevice() d: KitchenDevice) {
    const k = await this.keys(d);
    const menu = await this.catalog.getStoreMenu(k.tenant, k.store);
    return { device: { id: d.id, name: d.name, tenant: k.tenant, store: k.store, storeName: k.storeName }, menu };
  }

  @Post('orders')
  async order(@CurrentDevice() d: KitchenDevice, @Body() dto: KioskOrderDto) {
    kioskLimit(d.id);
    const k = await this.keys(d);
    return this.catalog.placeOrder(k.tenant, k.store, dto, { channel: 'totem' });
  }
}

/** Rotas do painel: aprovar código, trocar tela/nome e desconectar aparelhos. */
@Controller()
@UseGuards(JwtAuthGuard)
export class KitchenDevicesController {
  constructor(private readonly devices: KitchenDevicesService) {}

  @Get('stores/:storeId/kitchen-devices')
  @Roles('owner', 'manager')
  list(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.devices.list(user, storeId);
  }

  @Post('stores/:storeId/kitchen-devices')
  @Roles('owner', 'manager')
  approve(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: ApproveDto) {
    return this.devices.approve(user, storeId, dto);
  }

  @Patch('kitchen-devices/:id')
  @Roles('owner', 'manager')
  update(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: UpdateDeviceDto) {
    return this.devices.update(user, id, dto);
  }

  @Delete('kitchen-devices/:id')
  @Roles('owner', 'manager')
  revoke(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.devices.revoke(user, id);
  }
}
