import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'kysely';
import type { AuthUser } from '../common/auth-user';
import { DatabaseService, Trx } from '../db/database.service';
import type { OrderChannel, OrderStatus, OrderType, PaymentMethod } from '../db/types';

export interface OrdersFilter {
  from?: string;
  to?: string;
  q?: string;
  status?: OrderStatus | 'open';
  channel?: OrderChannel;
  type?: OrderType;
  payment?: PaymentMethod | 'none';
  unpaid?: boolean;
}

/** No máximo um ano por consulta. */
export const MAX_DAYS = 366;
/** O "dia" da loja vira no máximo até as 06:00. */
const MAX_CUTOFF_MINUTES = 6 * 60;

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;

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
  async storeClock(trx: Trx, storeId: string) {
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

  /**
   * Quanto cada pessoa vendeu: só os itens que ela lançou, em pedidos concluídos, com o desconto do pedido
   * dividido entre os itens e sem taxas. Pedido de um garçom não gera comissão aqui (ela é do garçom).
   */
  staff(user: AuthUser, storeId: string, from?: string, to?: string) {
    return this.database.withTenant(user, async (trx) => {
      const clock = await this.storeClock(trx, storeId);
      const end = to ?? clock.today;
      const start = from ?? addDays(end, -6);
      if (start > end) throw new BadRequestException('A data inicial é depois da final');
      if (daysBetween(start, end) > MAX_DAYS) throw new BadRequestException('Escolha um período de até 1 ano');
      const store = await trx.selectFrom('stores').select('staffCommissionPercent').where('id', '=', storeId).executeTakeFirstOrThrow();
      const percent = store.staffCommissionPercent == null ? null : Number(store.staffCommissionPercent);
      const { rows } = await sql<{ userId: string; name: string; orders: number; salesCents: number; baseCents: number }>`
        WITH parts AS (
          SELECT o.id AS order_id, o.waiter_id, l->>'userId' AS user_id, l->>'name' AS name,
            i.total_cents * (l->>'quantity')::numeric / nullif(i.quantity, 0)::numeric
              * greatest(o.subtotal_cents - o.discount_cents, 0) / nullif(o.subtotal_cents, 0) AS cents
          FROM orders o
          JOIN order_items i ON i.order_id = o.id
          CROSS JOIN LATERAL jsonb_array_elements(i.launched_by) l
          WHERE o.store_id = ${storeId} AND o.status = 'completed' AND l->>'userId' IS NOT NULL
            AND ${clock.dayOf(sql.ref('o.placed_at'))} BETWEEN ${start} AND ${end}
        )
        SELECT p.user_id, coalesce(max(u.name), max(p.name)) AS name, count(DISTINCT p.order_id)::int AS orders,
          coalesce(round(sum(p.cents)), 0)::int AS sales_cents,
          coalesce(round(sum(p.cents) FILTER (WHERE p.waiter_id IS NULL)), 0)::int AS base_cents
        FROM parts p LEFT JOIN users u ON u.id::text = p.user_id
        GROUP BY p.user_id ORDER BY sales_cents DESC, name`.execute(trx);
      return {
        from: start,
        to: end,
        commissionPercent: percent,
        staff: rows.map(({ baseCents, ...r }) => ({ ...r, commissionCents: percent == null ? null : Math.round((baseCents * percent) / 100) })),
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

      // hora do relógio da loja (00–23), sem a virada do dia de operação
      const hour = sql<number>`extract(hour FROM o.placed_at AT TIME ZONE ${clock.timezone})::int`;
      // dia da semana do dia de operação (0 = domingo)
      const weekday = sql<number>`extract(dow FROM (${day})::date)::int`;
      // itens vendidos (sem cancelados)
      const items = () =>
        trx
          .selectFrom('orderItems as oi')
          .innerJoin('orders as o', 'o.id', 'oi.orderId')
          .where('o.storeId', '=', storeId)
          .where('o.status', '<>', 'cancelled')
          .where(inRange(start, end));

      const [byDay, byChannel, byType, previous, byHour, byWeekday, topItems, topFlavors] = await Promise.all([
        base().select([day.as('day'), ...metrics]).where(inRange(start, end)).groupBy(sql`1`).execute(),
        // origem + de qual link veio (catálogo pelo Instagram, pelo Facebook…)
        base().select(['o.channel', 'o.source', ...metrics]).where(inRange(start, end)).groupBy(['o.channel', 'o.source']).execute(),
        base().select(['o.type', ...metrics]).where(inRange(start, end)).groupBy('o.type').execute(),
        base().select([...metrics]).where(inRange(prevStart, prevEnd)).executeTakeFirstOrThrow(),
        base().select([hour.as('hour'), ...metrics]).where(inRange(start, end)).groupBy(sql`1`).execute(),
        base().select([weekday.as('weekday'), ...metrics]).where(inRange(start, end)).groupBy(sql`1`).execute(),
        // mais vendidos: pelo nome gravado no pedido ("X-Burger", "Pizza Grande", "Açaí 500 ml")
        items()
          // por peso: quantidade em porções de 100 g (a tela mostra em kg); a ordem conta quantas vezes foi pedido
          .select([
            'oi.name',
            sql<number>`round(sum(oi.quantity)::numeric, 2)::float8`.as('quantity'),
            sql<boolean>`bool_or(oi.sold_by_weight)`.as('soldByWeight'),
            sql<number>`sum(CASE WHEN oi.sold_by_weight THEN 1 ELSE oi.quantity END)::int`.as('rank'),
            sql<number>`sum(oi.total_cents)::int`.as('revenueCents'),
          ])
          .groupBy('oi.name')
          .orderBy('rank', 'desc')
          .orderBy('revenueCents', 'desc')
          .limit(10)
          .execute(),
        // sabores (categorias com tamanhos e sabores): em quantos itens apareceu, contando meio a meio
        items()
          .innerJoin('orderItemOptions as oo', 'oo.orderItemId', 'oi.id')
          .where('oi.pizza', 'is not', null)
          .where('oo.optionId', 'is', null)
          .select([sql<string>`regexp_replace(oo.name, '^[½⅓¼] ', '')`.as('name'), sql<number>`sum(oi.quantity)::int`.as('quantity')])
          .groupBy(sql`1`)
          .orderBy('quantity', 'desc')
          .limit(10)
          .execute(),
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
        // sempre as 24 horas e os 7 dias da semana, mesmo sem pedido
        byHour: Array.from({ length: 24 }, (_, h) => byHour.find((r) => r.hour === h) ?? { hour: h, orders: 0, revenueCents: 0, cancelled: 0 }),
        byWeekday: Array.from({ length: 7 }, (_, w) => ({
          ...(byWeekday.find((r) => r.weekday === w) ?? { weekday: w, orders: 0, revenueCents: 0, cancelled: 0 }),
          /** quantas vezes esse dia da semana aparece no período (para a média) */
          days: days.filter((d) => new Date(`${d.day}T12:00:00Z`).getUTCDay() === w).length,
        })),
        topItems,
        topFlavors,
      };
    });
  }

  /**
   * Histórico de pedidos por período (dia de operação da loja), com busca e filtros.
   * Atendente consulta, mas sem a soma do período (faturamento é do gerente).
   */
  orders(user: AuthUser, storeId: string, f: OrdersFilter, page: { limit: number; offset: number }) {
    return this.database.withTenant(user, async (trx) => {
      const clock = await this.storeClock(trx, storeId);
      const to = f.to ?? clock.today;
      const from = f.from ?? to;
      if (from > to) throw new BadRequestException('A data inicial é depois da final');
      if (daysBetween(from, to) > MAX_DAYS) throw new BadRequestException('Escolha um período de até 1 ano');
      const day = clock.dayOf(sql.ref('o.placed_at'));
      const term = f.q?.trim() ?? '';
      const digits = term.replace(/\D/g, '');
      const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
      const base = () => {
        let q = trx
          .selectFrom('orders as o')
          .where('o.storeId', '=', storeId)
          // folga de um dia para usar o índice; o corte exato é o dia de operação
          .where(sql<boolean>`o.placed_at BETWEEN ${addDays(from, -1)}::date AND ${addDays(to, 3)}::date`)
          .where(sql<boolean>`${day} BETWEEN ${from} AND ${to}`);
        if (f.status === 'open') q = q.where('o.status', 'in', ['placed', 'preparing', 'dispatch']);
        else if (f.status) q = q.where('o.status', '=', f.status);
        if (f.channel) q = q.where('o.channel', '=', f.channel);
        if (f.type) q = q.where('o.type', '=', f.type);
        if (f.payment === 'none') q = q.where('o.paymentMethod', 'is', null);
        else if (f.payment) q = q.where(sql<boolean>`(o.payment_method::text = ${f.payment} OR o.payment_parts @> ${JSON.stringify([{ method: f.payment }])}::jsonb)`);
        if (f.unpaid) q = q.where('o.isPaid', '=', false).where('o.status', '<>', 'cancelled');
        if (term)
          q = q.where((eb) =>
            eb.or([
              eb('o.customerName', 'ilike', like),
              // número curto é o do pedido; pedaço de código da plataforma, só a partir de 3 letras
              ...(term.length >= 3 ? [eb('o.externalDisplayId', 'ilike', like)] : []),
              ...(/^#?\d{1,6}$/.test(term) ? [eb('o.number', '=', Number(digits))] : []),
              ...(digits.length >= 4 && /^[\d\s()+#-]+$/.test(term) ? [eb('o.customerPhone', 'like', `%${digits}%`)] : []),
            ]),
          );
        return q;
      };
      const [rows, sum] = await Promise.all([
        base()
          .leftJoin('waiters as w', 'w.id', 'o.waiterId')
          .select([
            'o.id', 'o.number', 'o.placedAt', 'o.status', 'o.channel', 'o.source', 'o.externalDisplayId', 'o.type', 'o.tableLabel', 'o.customerName', 'o.customerPhone',
            'o.paymentMethod', 'o.paymentParts', 'o.isPaid', 'o.subtotalCents', 'o.deliveryFeeCents', 'o.serviceFeeCents', 'o.extraFeeCents', 'o.discountCents', 'o.totalCents', 'o.cancelReason',
            day.as('day'),
            sql<string>`(SELECT string_agg(CASE WHEN i.sold_by_weight THEN round(i.quantity * 100) || ' g ' ELSE i.quantity || 'x ' END || i.name, ', ' ORDER BY i.name) FROM order_items i WHERE i.order_id = o.id)`.as('itemsText'),
            sql<boolean>`EXISTS (SELECT 1 FROM order_changes c WHERE c.order_id = o.id)`.as('changed'),
          ])
          .orderBy('o.placedAt', 'desc')
          .orderBy('o.id')
          .limit(page.limit)
          .offset(page.offset)
          .execute(),
        base()
          .select([
            sql<number>`count(*)::int`.as('count'),
            sql<number>`count(*) FILTER (WHERE o.status <> 'cancelled')::int`.as('orders'),
            sql<number>`coalesce(sum(o.total_cents) FILTER (WHERE o.status <> 'cancelled'), 0)::bigint::float8`.as('revenueCents'),
            sql<number>`count(*) FILTER (WHERE o.status = 'cancelled')::int`.as('cancelled'),
            sql<number>`coalesce(sum(o.total_cents - payment_parts_cents(o.payment_parts)) FILTER (WHERE o.status <> 'cancelled' AND NOT o.is_paid), 0)::bigint::float8`.as('unpaidCents'),
          ])
          .executeTakeFirstOrThrow(),
      ]);
      const { count, ...totals } = sum;
      return { from, to, today: clock.today, count, totals: user.role === 'attendant' ? null : totals, orders: rows };
    });
  }

  /** Avaliações dos clientes no período: média, quantas de cada nota e os comentários mais recentes. */
  reviews(user: AuthUser, storeId: string, from?: string, to?: string) {
    return this.database.withTenant(user, async (trx) => {
      const clock = await this.storeClock(trx, storeId);
      const end = to ?? clock.today;
      const start = from ?? addDays(end, -29);
      if (start > end) throw new BadRequestException('A data inicial é depois da final');
      const day = clock.dayOf(sql.ref('r.created_at'));
      const base = () => trx.selectFrom('orderReviews as r').where('r.storeId', '=', storeId).where(sql<boolean>`${day} BETWEEN ${start} AND ${end}`);
      const [byRating, latest] = await Promise.all([
        base().select(['r.rating', sql<number>`count(*)::int`.as('count')]).groupBy('r.rating').execute(),
        // anônimo: sem nome, sem número do pedido e sem horário (só o dia)
        base()
          .select(['r.rating', 'r.comment', day.as('day')])
          .orderBy('r.createdAt', 'desc')
          .limit(50)
          .execute(),
      ]);
      const count = byRating.reduce((n, r) => n + r.count, 0);
      const sum = byRating.reduce((n, r) => n + r.rating * r.count, 0);
      return {
        from: start,
        to: end,
        count,
        average: count ? Math.round((sum / count) * 10) / 10 : null,
        byRating: [5, 4, 3, 2, 1].map((rating) => ({ rating, count: byRating.find((r) => r.rating === rating)?.count ?? 0 })),
        latest,
      };
    });
  }
}
