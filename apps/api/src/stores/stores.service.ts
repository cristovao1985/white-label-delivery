import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { storeModules, storePlatforms } from '../common/integration-access';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import { isOpenAt } from './opening-hours';
import { fold } from '../common/fold';
import { insertNeighborhoods } from './neighborhoods';
import {
  AddNeighborhoodsDto,
  CreateNeighborhoodDto,
  CreateStoreDto,
  OpeningHourDto,
  SetNeighborhoodsFeeDto,
  SpecialHourDto,
  UpdateNeighborhoodDto,
  UpdateStoreDto,
} from './stores.dto';

const point = (lat: number, lng: number) =>
  sql<string>`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;

const STORE_COLUMNS = [
  'id',
  'name',
  'slug',
  'phone',
  'zipCode',
  'street',
  'number',
  'complement',
  'neighborhood',
  'city',
  'state',
  'timezone',
  'acceptsDelivery',
  'acceptsPickup',
  'acceptsDineIn',
  'deliveryTimeMin',
  'deliveryTimeMax',
  'pickupTimeMin',
  'pickupTimeMax',
  'minOrderCents',
  'isPaused',
  'pausedUntil',
  'isActive',
  'pizzaPricing',
  'showInMarketplace',
  'acceptsScheduled',
  'dailyOrderNumbers',
  'autoPrepareCatalog',
  'autoPrepareManual',
  'useWaiters',
  'tableCount',
  'serviceFeePercent',
  'waiterPayMode',
  'staffCommissionPercent',
  'acceptsTab',
  'paymentMethods',
  'voucherBrands',
  'autoFinishOrders',
  'askReview',
  'alertSound',
  'alertRepeat',
] as const;

const NEIGHBORHOOD_COLUMNS = ['id', 'name', 'city', 'feeCents', 'minOrderCents', 'extraTimeMin', 'isActive'] as const;

@Injectable()
export class StoresService {
  constructor(private readonly database: DatabaseService) {}

  // ------------------------------------------------------------------ lojas

  async list(user: AuthUser) {
    const stores = await this.database.withTenant(user, (trx) =>
      trx
        .selectFrom('stores')
        .select(['id', 'name', 'slug', 'city', 'state', 'isPaused', 'isActive', 'useWaiters', 'tableCount', 'acceptsTab', 'alertSound', 'alertRepeat'])
        .orderBy('name')
        .execute(),
    );
    // recursos liberados pela plataforma (monitor da cozinha, totem, comanda de papel)
    const ids = stores.map((s) => s.id);
    const modulesOf = await storeModules(this.database.db, ids);
    const platformsOf = await storePlatforms(this.database.db, ids);
    return stores.map((s) => ({ ...s, modules: modulesOf(s.id), platforms: platformsOf(s.id) }));
  }

  get(user: AuthUser, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const store = await trx
        .selectFrom('stores')
        .select(STORE_COLUMNS)
        .select([
          sql<number>`ST_Y(location::geometry)`.as('latitude'),
          sql<number>`ST_X(location::geometry)`.as('longitude'),
        ])
        .where('id', '=', id)
        .executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');

      const openingHours = await this.openingHours(trx, id);
      const specialHours = await this.specialHours(trx, id);
      const isOpenNow = !store.isPaused && store.isActive && isOpenAt(new Date(), store.timezone, openingHours, specialHours);
      // numeric vem do banco como texto ("10.00")
      const serviceFeePercent = store.serviceFeePercent == null ? null : Number(store.serviceFeePercent);
      const staffCommissionPercent = store.staffCommissionPercent == null ? null : Number(store.staffCommissionPercent);
      return { ...store, serviceFeePercent, staffCommissionPercent, isOpenNow, openingHours, specialHours };
    });
  }

  create(user: AuthUser, dto: CreateStoreDto) {
    // quem cuida só de algumas lojas não cria loja nova (ela ficaria fora do acesso dele)
    if (user.storeIds) throw new ForbiddenException('Só quem tem acesso a todas as lojas pode criar uma loja nova');
    const { latitude, longitude, ...rest } = dto;
    return this.database.withTenant(user, async (trx) => {
      const first = !(await trx.selectFrom('stores').select('id').limit(1).executeTakeFirst());
      const store = await trx
        .insertInto('stores')
        .values({ ...rest, tenantId: user.tenantId, location: point(latitude, longitude) })
        .returning(['id'])
        .executeTakeFirstOrThrow();
      if (first) {
        // bairros marcados no formulário de cadastro: entram desativados, a loja só define a taxa
        const request = await trx.selectFrom('signupRequests').select(['city', 'neighborhoods']).where('tenantId', '=', user.tenantId).where('neighborhoods', 'is not', null).executeTakeFirst();
        if (request?.neighborhoods) {
          const city = fold(request.city) === fold(rest.city) ? rest.city : request.city;
          await insertNeighborhoods(trx, { tenantId: user.tenantId, storeId: store.id, city, names: request.neighborhoods });
        }
      }
      return store;
    });
  }

  async update(user: AuthUser, id: string, dto: UpdateStoreDto) {
    const { latitude, longitude, ...rest } = dto;
    const hasLocation = latitude !== undefined && longitude !== undefined;
    // a validação pode deixar campos com undefined: só entra o que veio de fato
    const patch = Object.fromEntries(
      Object.entries({ ...rest, ...(hasLocation ? { location: point(latitude, longitude) } : {}) }).filter(([, v]) => v !== undefined),
    ) as typeof rest & { pausedUntil?: null };
    if (patch.isPaused !== undefined) patch.pausedUntil = null; // pausa sem hora para acabar
    const updated = await this.database.withTenant(user, (trx) =>
      // nada para mudar: só confere se a loja existe (UPDATE sem SET é erro de SQL)
      Object.keys(patch).length
        ? trx.updateTable('stores').set(patch).where('id', '=', id).returning(['id']).executeTakeFirst()
        : trx.selectFrom('stores').select('id').where('id', '=', id).executeTakeFirst(),
    );
    if (!updated) throw new NotFoundException('Loja não encontrada');
    return this.get(user, id);
  }

  /** Pausa os pedidos; com minutos, a loja volta sozinha (ResumeStoresService). */
  async setPaused(user: AuthUser, id: string, isPaused: boolean, minutes?: number) {
    const pausedUntil = isPaused && minutes ? new Date(Date.now() + minutes * 60_000) : null;
    const r = await this.database.withTenant(user, (trx) => trx.updateTable('stores').set({ isPaused, pausedUntil }).where('id', '=', id).executeTakeFirst());
    if (!r.numUpdatedRows) throw new NotFoundException('Loja não encontrada');
    return this.get(user, id);
  }

  // --------------------------------------------------------------- horários

  /** Substitui todos os turnos semanais da loja. */
  setOpeningHours(user: AuthUser, storeId: string, hours: OpeningHourDto[]) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      await trx.deleteFrom('storeOpeningHours').where('storeId', '=', storeId).execute();
      if (hours.length) {
        await trx
          .insertInto('storeOpeningHours')
          .values(hours.map((h) => ({ ...h, storeId, tenantId: user.tenantId })))
          .execute();
      }
      return this.openingHours(trx, storeId);
    });
  }

  /** Cria ou substitui a exceção de uma data (feriado, horário especial). */
  upsertSpecialHour(user: AuthUser, storeId: string, dto: SpecialHourDto) {
    const values = {
      isClosed: dto.isClosed,
      opensAt: dto.isClosed ? null : (dto.opensAt ?? null),
      closesAt: dto.isClosed ? null : (dto.closesAt ?? null),
      note: dto.note ?? null,
    };
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      await trx
        .insertInto('storeSpecialHours')
        .values({ ...values, date: dto.date, storeId, tenantId: user.tenantId })
        .onConflict((oc) => oc.columns(['storeId', 'date']).doUpdateSet(values))
        .execute();
      return this.specialHours(trx, storeId);
    });
  }

  async deleteSpecialHour(user: AuthUser, storeId: string, date: string) {
    await this.database.withTenant(user, (trx) =>
      trx.deleteFrom('storeSpecialHours').where('storeId', '=', storeId).where('date', '=', sql<Date>`${date}::date`).execute(),
    );
  }

  // ---------------------------------------------------------------- bairros

  listNeighborhoods(user: AuthUser, storeId: string) {
    return this.database.withTenant(user, (trx) =>
      trx
        .selectFrom('deliveryNeighborhoods')
        .select(NEIGHBORHOOD_COLUMNS)
        .where('storeId', '=', storeId)
        .orderBy('city')
        .orderBy('name')
        .execute(),
    );
  }

  createNeighborhood(user: AuthUser, storeId: string, dto: CreateNeighborhoodDto) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      return trx
        .insertInto('deliveryNeighborhoods')
        .values({ ...dto, storeId, tenantId: user.tenantId })
        .returning(NEIGHBORHOOD_COLUMNS)
        .executeTakeFirstOrThrow();
    });
  }

  /** Vários de uma vez; os que a loja já tem ficam como estão. */
  addNeighborhoods(user: AuthUser, storeId: string, dto: AddNeighborhoodsDto) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      return { added: await insertNeighborhoods(trx, { tenantId: user.tenantId, storeId, ...dto }) };
    });
  }

  async setNeighborhoodsFee(user: AuthUser, storeId: string, dto: SetNeighborhoodsFeeDto) {
    const r = await this.database.withTenant(user, (trx) =>
      trx
        .updateTable('deliveryNeighborhoods')
        .set({ feeCents: dto.feeCents, isActive: true })
        .where('storeId', '=', storeId)
        .where('id', 'in', dto.ids)
        .executeTakeFirst(),
    );
    if (!r.numUpdatedRows) throw new NotFoundException('Bairro não encontrado');
    return { updated: Number(r.numUpdatedRows) };
  }

  async updateNeighborhood(user: AuthUser, storeId: string, id: string, dto: UpdateNeighborhoodDto) {
    const row = await this.database.withTenant(user, (trx) =>
      trx
        .updateTable('deliveryNeighborhoods')
        .set(dto)
        .where('id', '=', id)
        .where('storeId', '=', storeId)
        .returning(NEIGHBORHOOD_COLUMNS)
        .executeTakeFirst(),
    );
    if (!row) throw new NotFoundException('Bairro não encontrado');
    return row;
  }

  async deleteNeighborhood(user: AuthUser, storeId: string, id: string) {
    const res = await this.database.withTenant(user, (trx) =>
      trx.deleteFrom('deliveryNeighborhoods').where('id', '=', id).where('storeId', '=', storeId).executeTakeFirst(),
    );
    if (!res.numDeletedRows) throw new NotFoundException('Bairro não encontrado');
  }

  // --------------------------------------------------------------- internos

  private async assertStore(trx: Trx, storeId: string) {
    const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');
  }

  private openingHours(trx: Trx, storeId: string) {
    return trx
      .selectFrom('storeOpeningHours')
      .select([
        'weekday',
        sql<string>`to_char(opens_at, 'HH24:MI')`.as('opensAt'),
        sql<string>`to_char(closes_at, 'HH24:MI')`.as('closesAt'),
      ])
      .where('storeId', '=', storeId)
      .orderBy('weekday')
      .orderBy('opensAt')
      .execute();
  }

  private specialHours(trx: Trx, storeId: string) {
    return trx
      .selectFrom('storeSpecialHours')
      .select([
        sql<string>`to_char(date, 'YYYY-MM-DD')`.as('date'),
        'isClosed',
        sql<string | null>`to_char(opens_at, 'HH24:MI')`.as('opensAt'),
        sql<string | null>`to_char(closes_at, 'HH24:MI')`.as('closesAt'),
        'note',
      ])
      .where('storeId', '=', storeId)
      .where('date', '>=', sql<Date>`current_date - 1`)
      .orderBy('date')
      .execute();
  }
}
