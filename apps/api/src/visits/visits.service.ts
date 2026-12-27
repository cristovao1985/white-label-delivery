import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService } from '../db/database.service';
import type { DB } from '../db/types';
import { addDays, daysBetween, MAX_DAYS, ReportsService } from '../reports/reports.service';

const PLATFORM_TZ = 'America/Sao_Paulo';

/** Um valor por dia do período. Antes da primeira visita contada não há dado: null (e não zero). */
function fill(from: string, to: string, since: string | null, rows: { day: string; visits: number }[]) {
  const byDay = new Map(rows.map((r) => [r.day, r.visits]));
  return Array.from({ length: daysBetween(from, to) }, (_, i) => {
    const day = addDays(from, i);
    return { day, visits: since && day >= since ? (byDay.get(day) ?? 0) : null };
  });
}

/** Soma as 24 posições de vários dias. */
const sumHours = (rows: { hours: number[] }[]) => Array.from({ length: 24 }, (_, h) => rows.reduce((n, r) => n + r.hours[h], 0));

/** Visitas por dia ao cardápio de cada loja e à vitrine. Só totais: nada do visitante é guardado. */
@Injectable()
export class VisitsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly reports: ReportsService,
  ) {}

  async countStore(tenantKey: string, storeSlug: string) {
    const key = tenantKey.toLowerCase();
    const tenant = await this.database.db
      .selectFrom('tenants')
      .select('id')
      .where((eb) => eb.or([eb('slug', '=', key), eb('customDomain', '=', key)]))
      .where('isActive', '=', true)
      .executeTakeFirst();
    if (!tenant) throw new NotFoundException('Loja não encontrada');
    await this.database.withTenant({ tenantId: tenant.id }, async (trx) => {
      const store = await trx.selectFrom('stores').select('id').where('slug', '=', storeSlug).where('isActive', '=', true).executeTakeFirst();
      if (!store) throw new NotFoundException('Loja não encontrada');
      const { today, timezone } = await this.reports.storeClock(trx, store.id);
      const hour = await this.hourAt(trx, timezone);
      await sql`INSERT INTO store_visits (tenant_id, store_id, day, hours) VALUES (${tenant.id}, ${store.id}, ${today}::date, visit_hours(${hour}::int))
                ON CONFLICT (store_id, day) DO UPDATE SET visits = store_visits.visits + 1, hours[${hour}::int + 1] = store_visits.hours[${hour}::int + 1] + 1`.execute(trx);
    });
  }

  /** Hora do relógio (0 a 23) no fuso informado. */
  private async hourAt(db: Kysely<DB>, timezone: string) {
    return (await sql<{ hour: number }>`SELECT extract(hour FROM now() AT TIME ZONE ${timezone})::int AS hour`.execute(db)).rows[0].hour;
  }

  async countMarketplace() {
    const hour = await this.hourAt(this.database.db, PLATFORM_TZ);
    await sql`INSERT INTO marketplace_visits (day, hours) VALUES ((now() AT TIME ZONE ${PLATFORM_TZ})::date, visit_hours(${hour}::int))
              ON CONFLICT (day) DO UPDATE SET visits = marketplace_visits.visits + 1, hours[${hour}::int + 1] = marketplace_visits.hours[${hour}::int + 1] + 1`.execute(this.database.db);
  }

  /** Relatório da loja: visitas por dia e quantos pedidos vieram do cardápio. */
  storeReport(user: AuthUser, storeId: string, from?: string, to?: string) {
    return this.database.withTenant(user, async (trx) => {
      const clock = await this.reports.storeClock(trx, storeId);
      const end = to ?? clock.today;
      const start = from ?? addDays(end, -6);
      if (start > end) throw new BadRequestException('A data inicial é depois da final');
      const length = daysBetween(start, end);
      if (length > MAX_DAYS) throw new BadRequestException('Escolha um período de até 1 ano');
      const prevStart = addDays(start, -length);

      const first = (
        await sql<{ day: string | null; at: Date | null }>`SELECT to_char(min(day), 'YYYY-MM-DD') AS day, min(first_at) AS at FROM store_visits WHERE store_id = ${storeId}`.execute(trx)
      ).rows[0];
      const { rows } = await sql<{ day: string; visits: number; hours: number[] }>`
        SELECT to_char(day, 'YYYY-MM-DD') AS day, visits, hours FROM store_visits
        WHERE store_id = ${storeId} AND day BETWEEN ${prevStart}::date AND ${end}::date`.execute(trx);
      // pedidos do robô chegam pelo WhatsApp, sem visita ao cardápio
      const orderHours = first.at
        ? (
            await sql<{ hour: number; n: number }>`
              SELECT extract(hour FROM o.placed_at AT TIME ZONE ${clock.timezone})::int AS hour, count(*)::int AS n FROM orders o
              WHERE o.store_id = ${storeId} AND o.channel = 'catalog' AND o.source IS DISTINCT FROM 'robo' AND o.status <> 'cancelled'
                AND o.placed_at >= ${first.at} AND ${clock.dayOf(sql.ref('o.placed_at'))} BETWEEN ${start} AND ${end}
              GROUP BY 1`.execute(trx)
          ).rows
        : [];
      const sum = (a: string, b: string) => rows.filter((r) => r.day >= a && r.day <= b).reduce((n, r) => n + r.visits, 0);
      return {
        from: start,
        to: end,
        today: clock.today,
        since: first.day,
        days: fill(start, end, first.day, rows),
        visits: sum(start, end),
        // só compara se o período anterior inteiro já era contado
        previousVisits: first.day && first.day <= prevStart ? sum(prevStart, addDays(start, -1)) : null,
        orders: orderHours.reduce((n, r) => n + r.n, 0),
        visitsByHour: sumHours(rows.filter((r) => r.day >= start)),
        ordersByHour: Array.from({ length: 24 }, (_, h) => orderHours.find((r) => r.hour === h)?.n ?? 0),
      };
    });
  }

  /** Super admin: vitrine e cardápios (todos ou de uma loja), por dia, e o total de cada loja. */
  async platformReport(days: number, storeId?: string) {
    const db = this.database.db;
    const today = (await sql<{ day: string }>`SELECT to_char(now() AT TIME ZONE ${PLATFORM_TZ}, 'YYYY-MM-DD') AS day`.execute(db)).rows[0].day;
    const from = addDays(today, -(days - 1));
    const [market, marketSince, menus, hours, stores] = await Promise.all([
      sql<{ day: string; visits: number; hours: number[] }>`SELECT to_char(day, 'YYYY-MM-DD') AS day, visits, hours FROM marketplace_visits WHERE day BETWEEN ${from}::date AND ${today}::date`.execute(db),
      sql<{ day: string | null }>`SELECT to_char(min(day), 'YYYY-MM-DD') AS day FROM marketplace_visits`.execute(db),
      sql<{ day: string; visits: number }>`SELECT day, visits FROM platform_visit_days(${from}::date, ${today}::date, ${storeId ?? null}::uuid)`.execute(db),
      sql<{ hour: number; visits: number; orders: number }>`SELECT hour, visits, orders FROM platform_visit_hours(${from}::date, ${today}::date, ${storeId ?? null}::uuid) ORDER BY hour`.execute(db),
      sql<{ storeId: string; storeName: string; tenantName: string; since: string; visits: number; orders: number }>`
        SELECT * FROM platform_visit_stores(${from}::date, ${today}::date) ORDER BY visits DESC, tenant_name, store_name`.execute(db),
    ]);
    const scope = stores.rows.filter((s) => !storeId || s.storeId === storeId);
    const menusSince = scope.reduce<string | null>((min, s) => (!min || s.since < min ? s.since : min), null);
    const m = fill(from, today, marketSince.rows[0].day, market.rows);
    const c = fill(from, today, menusSince, menus.rows);
    return {
      from,
      to: today,
      today,
      days: m.map((d, i) => ({ day: d.day, marketplace: d.visits, menus: c[i].visits })),
      hours: { marketplace: sumHours(market.rows), menus: hours.rows.map((r) => r.visits), orders: hours.rows.map((r) => r.orders) },
      stores: stores.rows,
    };
  }
}
