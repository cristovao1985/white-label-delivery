import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';

/** No máximo um ano por consulta. */
const MAX_DAYS = 366;
/** O "dia" da loja vira no máximo até as 06:00. */
const MAX_CUTOFF_MINUTES = 6 * 60;

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

/**
 * Relatórios de vendas.
 *
 * "Dia" = dia de operação da loja, no fuso dela: se a loja fecha depois da meia-noite (ex.: 18:00–02:00),
 * um pedido às 00:30 conta para o dia anterior. Faturamento = pedidos não cancelados (em andamento + concluídos).
 */
@Injectable()
export class ReportsService {
  constructor(private readonly database: DatabaseService) {}

  /** Minutos depois da meia-noite em que o dia de operação vira (último fechamento que passa da meia-noite). */
  private async storeClock(trx: Trx, storeId: string) {
    const store = await trx.selectFrom('stores').select(['id', 'timezone']).where('id', '=', storeId).executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');
    const hours = await trx.selectFrom('storeOpeningHours').select(['opensAt', 'closesAt']).where('storeId', '=', storeId).execute();
    const overnight = hours.map((h) => [toMinutes(String(h.opensAt)), toMinutes(String(h.closesAt))]).filter(([o, c]) => c < o).map(([, c]) => c);
    const cutoff = Math.min(MAX_CUTOFF_MINUTES, Math.max(0, ...overnight));
    // expressão SQL do dia de operação de um instante
    const dayOf = (col: ReturnType<typeof sql>) => sql<string>`to_char((${col} AT TIME ZONE ${store.timezone}) - make_interval(mins => ${cutoff}), 'YYYY-MM-DD')`;
    const today = (await sql<{ day: string }>`SELECT ${dayOf(sql`now()`)} AS day`.execute(trx)).rows[0].day;
    return { timezone: store.timezone, cutoffMinutes: cutoff, dayOf, today };
  }

  /** Números de hoje para a faixa do quadro de pedidos. */
  today(user: AuthUser, storeId: string) {
    return this.database.withTenant(user, async (trx) => {
      const clock = await this.storeClock(trx, storeId);
      const r = await trx
        .selectFrom('orders as o')
        .select([
          sql<number>`count(*) FILTER (WHERE o.status <> 'cancelled')::int`.as('orders'),
          sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE o.status <> 'cancelled'), 0)::int`.as('revenueCents'),
          sql<number>`count(*) FILTER (WHERE o.status = 'cancelled')::int`.as('cancelled'),
          sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE o.status = 'cancelled'), 0)::int`.as('cancelledCents'),
          sql<number>`count(*) FILTER (WHERE o.status IN ('placed', 'preparing', 'dispatch'))::int`.as('open'),
        ])
        .where('o.storeId', '=', storeId)
        .where(sql<boolean>`${clock.dayOf(sql.ref('o.placed_at'))} = ${clock.today}`)
        .executeTakeFirstOrThrow();
      return {
        day: clock.today,
        cutoffMinutes: clock.cutoffMinutes,
        ...r,
        avgTicketCents: r.orders ? Math.round(r.revenueCents / r.orders) : 0,
      };
    });
  }

  /** Evolução por dia no período, comparação com o período anterior e divisão por origem e por tipo. */
  sales(user: AuthUser, storeId: string, from?: string, to?: string) {
    return this.database.withTenant(user, async (trx) => {
      const clock = await this.storeClock(trx, storeId);
      const end = to ?? clock.today;
      const start = from ?? addDays(end, -6);
      if (start > end) throw new BadRequestException('A data inicial é depois da final');
      const length = daysBetween(start, end);
      if (length > MAX_DAYS) throw new BadRequestException('Escolha um período de até 1 ano');
      const prevStart = addDays(start, -length);
      const prevEnd = addDays(start, -1);

      const day = clock.dayOf(sql.ref('o.placed_at'));
      const inRange = (a: string, b: string) => sql<boolean>`${day} BETWEEN ${a} AND ${b}`;
      const metrics = [
        sql<number>`count(*) FILTER (WHERE o.status <> 'cancelled')::int`.as('orders'),
        sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE o.status <> 'cancelled'), 0)::int`.as('revenueCents'),
        sql<number>`count(*) FILTER (WHERE o.status = 'cancelled')::int`.as('cancelled'),
      ] as const;
      const base = () => trx.selectFrom('orders as o').where('o.storeId', '=', storeId);

      const [byDay, byChannel, byType, previous] = await Promise.all([
        base().select([day.as('day'), ...metrics]).where(inRange(start, end)).groupBy(sql`1`).execute(),
        base().select(['o.channel', ...metrics]).where(inRange(start, end)).groupBy('o.channel').execute(),
        base().select(['o.type', ...metrics]).where(inRange(start, end)).groupBy('o.type').execute(),
        base().select([...metrics]).where(inRange(prevStart, prevEnd)).executeTakeFirstOrThrow(),
      ]);

      // todos os dias do período, inclusive os sem pedido
      const found = new Map(byDay.map((d) => [d.day, d]));
      const days = Array.from({ length }, (_, i) => {
        const d = addDays(start, i);
        return found.get(d) ?? { day: d, orders: 0, revenueCents: 0, cancelled: 0 };
      });
      const sum = (k: 'orders' | 'revenueCents' | 'cancelled') => days.reduce((n, d) => n + d[k], 0);
      const totals = { orders: sum('orders'), revenueCents: sum('revenueCents'), cancelled: sum('cancelled') };
      const byRevenue = <T extends { revenueCents: number; orders: number }>(a: T, b: T) => b.revenueCents - a.revenueCents || b.orders - a.orders;

      return {
        from: start,
        to: end,
        today: clock.today,
        cutoffMinutes: clock.cutoffMinutes,
        days,
        totals: { ...totals, avgTicketCents: totals.orders ? Math.round(totals.revenueCents / totals.orders) : 0 },
        previous: {
          from: prevStart,
          to: prevEnd,
          ...previous,
          avgTicketCents: previous.orders ? Math.round(previous.revenueCents / previous.orders) : 0,
        },
        byChannel: byChannel.sort(byRevenue),
        byType: byType.sort(byRevenue),
      };
    });
  }
}
