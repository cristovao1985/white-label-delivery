import { sql } from 'kysely';

/**
 * Saída da rota.
 * Ao despachar, a rota nasce "aguardando saída" (status assigned): o motoboy pode estar esperando outros pedidos.
 * Ela passa a "em rota" quando:
 *  - o entregador toca em "Iniciar rota" (link/QR) ou a loja toca em "Saiu" no painel;
 *  - alguma parada já foi entregue;
 *  - ou passam AUTO_START_MIN minutos do despacho (para quem usa só a folha impressa e ninguém marca).
 * A última regra é calculada na leitura (sem tarefa agendada): o status gravado continua "assigned".
 */
export const AUTO_START_MIN = 10;

/** SQL booleano: a rota (alias da tabela deliveries) já saiu? */
export const routeStarted = (alias = 'd') => {
  const d = sql.raw(alias);
  return sql<boolean>`(${d}.status = 'on_route'
    OR ${d}.assigned_at < now() - make_interval(mins => ${AUTO_START_MIN})
    OR EXISTS (SELECT 1 FROM delivery_orders x WHERE x.delivery_id = ${d}.id AND x.delivered_at IS NOT NULL))`;
};

/** SQL: quando saiu (marcado, ou o horário em que a saída automática valeu); null se ainda não saiu. */
export const routeDepartedAt = (alias = 'd') => {
  const d = sql.raw(alias);
  return sql<Date | null>`CASE WHEN ${routeStarted(alias)}
    THEN coalesce(${d}.departed_at, least(now(), ${d}.assigned_at + make_interval(mins => ${AUTO_START_MIN})))
    ELSE NULL END`;
};
