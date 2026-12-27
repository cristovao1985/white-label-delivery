-- Visitas por hora do dia: 24 posições (0h a 23h, no relógio da loja; a vitrine, no de Brasília).
-- Continua só a soma. Dias contados antes desta migração ficam com zero em todas as horas.
CREATE FUNCTION visit_hours(p_hour int) RETURNS int[] LANGUAGE sql IMMUTABLE AS $$
  SELECT array_agg((g = p_hour)::int ORDER BY g) FROM generate_series(0, 23) g
$$;
ALTER TABLE store_visits ADD COLUMN hours int[] NOT NULL DEFAULT array_fill(0, ARRAY[24]) CHECK (cardinality(hours) = 24);
ALTER TABLE marketplace_visits ADD COLUMN hours int[] NOT NULL DEFAULT array_fill(0, ARRAY[24]) CHECK (cardinality(hours) = 24);

-- Super admin: visitas e pedidos do cardápio por hora, de todas as lojas ou de uma
CREATE FUNCTION platform_visit_hours(p_from date, p_to date, p_store uuid)
RETURNS TABLE (hour int, visits int, orders int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH v AS (
    SELECT (x.n - 1)::int AS hour, sum(x.c)::int AS visits
    FROM store_visits s CROSS JOIN LATERAL unnest(s.hours) WITH ORDINALITY x(c, n)
    WHERE s.day BETWEEN p_from AND p_to AND (p_store IS NULL OR s.store_id = p_store)
    GROUP BY 1
  ), o AS (
    SELECT extract(hour FROM o.placed_at AT TIME ZONE s.timezone)::int AS hour, count(*)::int AS orders
    FROM orders o
    JOIN stores s ON s.id = o.store_id
    JOIN LATERAL (SELECT min(f.first_at) AS at FROM store_visits f WHERE f.store_id = s.id) f ON f.at IS NOT NULL
    WHERE (p_store IS NULL OR o.store_id = p_store)
      AND o.channel = 'catalog' AND o.source IS DISTINCT FROM 'robo' AND o.status <> 'cancelled'
      AND o.placed_at >= f.at AND (o.placed_at AT TIME ZONE s.timezone)::date BETWEEN p_from AND p_to
    GROUP BY 1
  )
  SELECT g, coalesce(v.visits, 0), coalesce(o.orders, 0)
  FROM generate_series(0, 23) g LEFT JOIN v ON v.hour = g LEFT JOIN o ON o.hour = g
  ORDER BY g
$$;
REVOKE ALL ON FUNCTION platform_visit_hours(date, date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_visit_hours(date, date, uuid) TO app_user;
