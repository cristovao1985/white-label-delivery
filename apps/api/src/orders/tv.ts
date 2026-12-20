import type { Readable } from 'node:stream';
import { BadRequestException, Body, Controller, Delete, Get, Injectable, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { sql } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CatalogService } from '../catalog/catalog.service';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { IsImageRef } from '../common/image-ref';
import { assertModuleEnabled } from '../common/integration-access';
import { DatabaseService } from '../db/database.service';
import { asUser, CurrentDevice, DeviceGuard, type KitchenDevice } from './kitchen-devices';
import { TvVideoService, videoEnabled, videoUrl } from './tv-video';

/** Oxe TV: programação da TV do salão (produtos do cardápio e artes da loja) e pedidos prontos. */

const MAX_SLIDES = 60;
/** pedido pronto some da tela depois deste tempo, mesmo que ninguém conclua */
const READY_MINUTES = 30;
const HOUR = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULTS = { products: 'auto', seconds: 10, showPrice: true, showQr: true, videoSound: true };

class TvSettingsDto {
  @IsIn(['auto', 'chosen', 'off']) products: 'auto' | 'chosen' | 'off';
  @IsInt() @Min(4) @Max(120) seconds: number;
  @IsBoolean() showPrice: boolean;
  @IsBoolean() showQr: boolean;
  /** painel aberto desde antes desta opção não manda o campo */
  @IsOptional() @IsBoolean() videoSound?: boolean;
}

class AddSlidesDto {
  @IsOptional() @IsImageRef() image?: string;
  @IsOptional() @IsString() @MaxLength(80) title?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_SLIDES) @ArrayUnique() @IsUUID(undefined, { each: true }) productIds?: string[];
}

class UpdateSlideDto {
  @IsOptional() @IsString() @MaxLength(80) title?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsInt() @Min(4) @Max(120) seconds?: number | null;
  @IsOptional() @IsArray() @ArrayMinSize(1, { message: 'Escolha pelo menos um dia' }) @ArrayUnique() @IsInt({ each: true }) @Min(0, { each: true }) @Max(6, { each: true }) days?: number[];
  @IsOptional() @ValidateIf((_, v) => v !== null) @Matches(HOUR, { message: 'Hora inválida' }) fromTime?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @Matches(HOUR, { message: 'Hora inválida' }) toTime?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

class StartVideoDto {
  @IsInt() @Min(1) size: number;
  @IsString() @MaxLength(200) name: string;
}

class OrderSlidesDto {
  @IsArray() @ArrayMaxSize(MAX_SLIDES) @ArrayUnique() @IsUUID(undefined, { each: true }) ids: string[];
}

type Ctx = { tenantId: string; storeId: string; user: AuthUser };

@Injectable()
export class TvService {
  constructor(
    private readonly database: DatabaseService,
    private readonly catalog: CatalogService,
    private readonly video: TvVideoService,
  ) {}

  /** Dono ou gerente da loja, com a Oxe TV liberada. */
  async ctx(user: AuthUser, storeId: string): Promise<Ctx> {
    const store = await this.database.withTenant(user, (trx) => trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst());
    if (!store) throw new NotFoundException('Loja não encontrada');
    await assertModuleEnabled(this.database.db, storeId, 'tv');
    return { tenantId: user.tenantId, storeId, user };
  }

  /** Programação com o cardápio da loja. As artes vão sem a imagem (a tela busca uma a uma, só uma vez). */
  async program({ user, tenantId, storeId }: Ctx) {
    const { store, settings, slides } = await this.database.withTenant(user, async (trx) => ({
      store: await trx
        .selectFrom('stores as s')
        .innerJoin('tenants as t', 't.id', 's.tenantId')
        .select(['t.slug as tenant', 's.slug as store', 's.name as storeName', 's.timezone'])
        .where('s.id', '=', storeId)
        .where('t.id', '=', tenantId)
        .executeTakeFirst(),
      settings: await trx.selectFrom('tvSettings').select(['products', 'seconds', 'showPrice', 'showQr', 'videoSound']).where('storeId', '=', storeId).executeTakeFirst(),
      slides: await trx
        .selectFrom('tvSlides')
        .select(['id', 'productId', 'title', 'seconds', 'days', 'fromTime', 'toTime', 'isActive', 'videoFile', 'videoBytes'])
        .where('storeId', '=', storeId)
        .orderBy('sortOrder')
        .orderBy('createdAt')
        .execute(),
    }));
    if (!store) throw new NotFoundException('Loja não encontrada');
    const menu = await this.catalog.getStoreMenu(store.tenant, store.store);
    return { ...store, now: new Date().toISOString(), settings: settings ?? DEFAULTS, slides: slides.map(({ videoFile, ...s }) => ({ ...s, video: videoFile ? videoUrl(videoFile) : null })), menu, videoEnabled: videoEnabled() };
  }

  async image({ user, storeId }: Ctx, id: string) {
    const row = await this.database.withTenant(user, (trx) =>
      trx.selectFrom('tvSlides').select('image').where('id', '=', id).where('storeId', '=', storeId).executeTakeFirst(),
    );
    if (!row?.image) throw new NotFoundException('Arte não encontrada');
    return { image: row.image };
  }

  /** Pedidos prontos para o cliente buscar no balcão (entrega, mesa e comanda ficam de fora). */
  ready({ user, storeId }: Ctx) {
    return this.database.withTenant(user, async (trx) => {
      const rows = await trx
        .selectFrom('orders')
        .select(['id', 'number', 'customerName', 'dispatchedAt'])
        .where('storeId', '=', storeId)
        .where('status', '=', 'dispatch')
        .where('type', '!=', 'delivery')
        .where((eb) => eb.or([eb('tableLabel', 'is', null), eb('tableLabel', '=', '')]))
        .where('dispatchedAt', '>', sql<Date>`now() - make_interval(mins => ${READY_MINUTES})`)
        .orderBy('dispatchedAt', 'desc')
        .limit(12)
        .execute();
      // tela pública: só o primeiro nome
      return rows.map((r) => ({ id: r.id, number: r.number, name: String(r.customerName ?? '').trim().split(/\s+/)[0].slice(0, 16) }));
    });
  }

  /** Muda quando a loja mexe na programação: a TV recarrega na hora. */
  version({ user, storeId }: Ctx) {
    return this.database.withTenant(user, async (trx) => {
      const r = await sql<{ v: string }>`
        SELECT md5(coalesce((SELECT updated_at::text FROM tv_settings WHERE store_id = ${storeId}), '') ||
                   coalesce((SELECT string_agg(concat_ws('|', id, video_file, seconds, days::text, from_time, to_time, is_active, sort_order), ',' ORDER BY id) FROM tv_slides WHERE store_id = ${storeId}), '')) AS v`.execute(trx);
      return r.rows[0].v;
    });
  }

  async saveSettings({ user, tenantId, storeId }: Ctx, dto: TvSettingsDto) {
    const set = { products: dto.products, seconds: dto.seconds, showPrice: dto.showPrice, showQr: dto.showQr, ...(dto.videoSound === undefined ? {} : { videoSound: dto.videoSound }) };
    await this.database.withTenant(user, (trx) =>
      trx
        .insertInto('tvSettings')
        .values({ storeId, tenantId, ...set })
        .onConflict((oc) => oc.column('storeId').doUpdateSet({ ...set, updatedAt: new Date() }))
        .execute(),
    );
    return set;
  }

  async add({ user, tenantId, storeId }: Ctx, dto: AddSlidesDto) {
    if (!dto.image === !dto.productIds?.length) throw new BadRequestException('Envie uma arte ou escolha produtos');
    await this.database.withTenant(user, async (trx) => {
      const { n, last } = await trx
        .selectFrom('tvSlides')
        .select([sql<number>`count(*)::int`.as('n'), sql<number>`coalesce(max(sort_order), -1)::int`.as('last')])
        .where('storeId', '=', storeId)
        .executeTakeFirstOrThrow();
      if (n + (dto.productIds?.length ?? 1) > MAX_SLIDES) throw new BadRequestException(`A programação aceita até ${MAX_SLIDES} itens`);
      if (dto.image) {
        await trx.insertInto('tvSlides').values({ tenantId, storeId, image: dto.image, title: dto.title?.trim() ?? '', sortOrder: last + 1 }).execute();
        return;
      }
      const own = await trx.selectFrom('products').select('id').where('storeId', '=', storeId).where('id', 'in', dto.productIds!).execute();
      if (own.length !== dto.productIds!.length) throw new BadRequestException('Produto não encontrado nesta loja');
      await trx
        .insertInto('tvSlides')
        .values(dto.productIds!.map((productId, i) => ({ tenantId, storeId, productId, sortOrder: last + 1 + i })))
        .onConflict((oc) => oc.columns(['storeId', 'productId']).doNothing())
        .execute();
    });
    return { ok: true };
  }

  startVideo({ storeId }: Ctx, dto: StartVideoDto) {
    return this.video.start(storeId, dto.size, dto.name);
  }

  videoChunk({ storeId }: Ctx, id: string, offset: number, body: Readable) {
    return this.video.chunk(storeId, id, offset, body);
  }

  /** Um vídeo por loja: o novo entra no lugar do antigo (mesma posição, dias e horário), que é apagado. */
  async finishVideo({ user, tenantId, storeId }: Ctx, id: string) {
    const v = await this.video.finish(storeId, id);
    try {
      await this.database.withTenant(user, async (trx) => {
        const set = { videoFile: v.file, videoBytes: v.bytes, title: v.title };
        const old = await trx.updateTable('tvSlides').set(set).where('storeId', '=', storeId).where('videoFile', 'is not', null).executeTakeFirst();
        if (old.numUpdatedRows) return;
        const { n, last } = await trx
          .selectFrom('tvSlides')
          .select([sql<number>`count(*)::int`.as('n'), sql<number>`coalesce(max(sort_order), -1)::int`.as('last')])
          .where('storeId', '=', storeId)
          .executeTakeFirstOrThrow();
        if (n >= MAX_SLIDES) throw new BadRequestException(`A programação aceita até ${MAX_SLIDES} itens`);
        await trx.insertInto('tvSlides').values({ tenantId, storeId, ...set, sortOrder: last + 1 }).execute();
      });
    } catch (e) {
      await this.video.discard(v.file);
      throw e;
    }
    void this.video.sweep();
    return { ok: true };
  }

  async update(ctx: Ctx, id: string, dto: UpdateSlideDto) {
    if ((dto.fromTime === undefined) !== (dto.toTime === undefined) || !dto.fromTime !== !dto.toTime) throw new BadRequestException('Informe o começo e o fim do horário');
    if (dto.fromTime && dto.fromTime === dto.toTime) throw new BadRequestException('O começo e o fim do horário são iguais');
    const set = {
      ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
      ...(dto.seconds !== undefined ? { seconds: dto.seconds } : {}),
      ...(dto.days ? { days: [...dto.days].sort() } : {}),
      ...(dto.fromTime !== undefined ? { fromTime: dto.fromTime, toTime: dto.toTime } : {}),
      ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
    };
    if (!Object.keys(set).length) return { ok: true };
    const r = await this.database.withTenant(ctx.user, (trx) =>
      trx.updateTable('tvSlides').set(set).where('id', '=', id).where('storeId', '=', ctx.storeId).executeTakeFirst(),
    );
    if (!r.numUpdatedRows) throw new NotFoundException('Item não encontrado');
    return { ok: true };
  }

  async remove({ user, storeId }: Ctx, id: string) {
    await this.database.withTenant(user, (trx) => trx.deleteFrom('tvSlides').where('id', '=', id).where('storeId', '=', storeId).execute());
    void this.video.sweep(); // se era o vídeo, apaga o arquivo
    return { ok: true };
  }

  async order({ user, storeId }: Ctx, ids: string[]) {
    await this.database.withTenant(user, async (trx) => {
      for (const [i, id] of ids.entries()) await trx.updateTable('tvSlides').set({ sortOrder: i }).where('id', '=', id).where('storeId', '=', storeId).execute();
    });
    return { ok: true };
  }
}

const Uuid = new ParseUUIDPipe();
const fromDevice = (d: KitchenDevice): Ctx => ({ tenantId: d.tenantId, storeId: d.storeId, user: asUser(d) });

/** Rotas da TV conectada. */
@Controller('kds/tv')
@UseGuards(DeviceGuard)
export class TvDeviceController {
  constructor(private readonly tv: TvService) {}

  @Get()
  program(@CurrentDevice() d: KitchenDevice) {
    return this.tv.program(fromDevice(d));
  }

  @Get('media/:id')
  image(@CurrentDevice() d: KitchenDevice, @Param('id', Uuid) id: string) {
    return this.tv.image(fromDevice(d), id);
  }

  /** consulta leve, a cada poucos segundos: prontos, posição da tela e versão da programação */
  @Get('state')
  async state(@CurrentDevice() d: KitchenDevice) {
    const c = fromDevice(d);
    const [ready, version] = await Promise.all([d.showReady ? this.tv.ready(c) : [], this.tv.version(c)]);
    return { rotation: d.rotation, ready, version };
  }
}

/** Totem parado na tela inicial: os mesmos pedidos prontos. */
@Controller('kds/kiosk')
@UseGuards(DeviceGuard)
export class KioskReadyController {
  constructor(private readonly tv: TvService) {}

  @Get('ready')
  async ready(@CurrentDevice() d: KitchenDevice) {
    return { ready: d.showReady ? await this.tv.ready(fromDevice(d)) : [] };
  }
}

/** Rotas do painel: montar a programação. */
@Controller('stores/:storeId/tv')
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager')
export class TvController {
  constructor(private readonly tv: TvService) {}

  @Get()
  async program(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.tv.program(await this.tv.ctx(user, storeId));
  }

  @Get('slides/:id/image')
  async image(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string) {
    return this.tv.image(await this.tv.ctx(user, storeId), id);
  }

  @Put('settings')
  async settings(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: TvSettingsDto) {
    return this.tv.saveSettings(await this.tv.ctx(user, storeId), dto);
  }

  @Post('slides')
  async add(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: AddSlidesDto) {
    return this.tv.add(await this.tv.ctx(user, storeId), dto);
  }

  @Post('video')
  async startVideo(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: StartVideoDto) {
    return this.tv.startVideo(await this.tv.ctx(user, storeId), dto);
  }

  /** corpo cru (application/octet-stream), gravado direto no disco */
  @Put('video/:id')
  async videoChunk(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string, @Query('offset', ParseIntPipe) offset: number, @Req() req: Readable) {
    return this.tv.videoChunk(await this.tv.ctx(user, storeId), id, offset, req);
  }

  @Post('video/:id/finish')
  async finishVideo(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string) {
    return this.tv.finishVideo(await this.tv.ctx(user, storeId), id);
  }

  @Put('order')
  async order(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: OrderSlidesDto) {
    return this.tv.order(await this.tv.ctx(user, storeId), dto.ids);
  }

  @Patch('slides/:id')
  async update(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string, @Body() dto: UpdateSlideDto) {
    return this.tv.update(await this.tv.ctx(user, storeId), id, dto);
  }

  @Delete('slides/:id')
  async remove(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Param('id', Uuid) id: string) {
    return this.tv.remove(await this.tv.ctx(user, storeId), id);
  }
}
