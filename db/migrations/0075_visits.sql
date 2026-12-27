-- Visitas por dia: ao cardápio de cada loja e à vitrine da plataforma.
-- Só o total do dia (cada aparelho conta uma vez por dia; quem controla é o navegador). Nada sobre o visitante é guardado.
CREATE TABLE store_visits (
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id   uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  day        date NOT NULL,                       -- dia de operação da loja, como nos relatórios de venda
  visits     int NOT NULL DEFAULT 1 CHECK (visits > 0),
  first_at   timestamptz NOT NULL DEFAULT now(),  -- a comparação com pedidos só vale a partir da primeira visita contada
  PRIMARY KEY (store_id, day)
);
ALTER TABLE store_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE store_visits FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON store_visits
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY store_scope ON store_visits AS RESTRICTIVE USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON store_visits TO app_user;

CREATE TABLE marketplace_visits (
  day     date PRIMARY KEY,
  visits  int NOT NULL DEFAULT 1 CHECK (visits > 0)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON marketplace_visits TO app_user;

-- Super admin: atravessa os clientes (RLS), por isso roda como dono das tabelas. Só números.
CREATE FUNCTION platform_visit_days(p_from date, p_to date, p_store uuid)
RETURNS TABLE (day text, visits int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT to_char(v.day, 'YYYY-MM-DD'), sum(v.visits)::int
  FROM store_visits v
  WHERE v.day BETWEEN p_from AND p_to AND (p_store IS NULL OR v.store_id = p_store)
  GROUP BY v.day
$$;

CREATE FUNCTION platform_visit_stores(p_from date, p_to date)
RETURNS TABLE (store_id uuid, store_name text, tenant_name text, since text, visits int, orders int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id, s.name::text, t.name::text, to_char(f.day, 'YYYY-MM-DD'),
         coalesce((SELECT sum(v.visits)::int FROM store_visits v WHERE v.store_id = s.id AND v.day BETWEEN p_from AND p_to), 0),
         (SELECT count(*)::int FROM orders o
           WHERE o.store_id = s.id AND o.channel = 'catalog' AND o.source IS DISTINCT FROM 'robo' AND o.status <> 'cancelled'
             AND o.placed_at >= f.at AND (o.placed_at AT TIME ZONE s.timezone)::date BETWEEN p_from AND p_to)
  FROM stores s
  JOIN tenants t ON t.id = s.tenant_id
  JOIN LATERAL (SELECT min(v.day) AS day, min(v.first_at) AS at FROM store_visits v WHERE v.store_id = s.id) f ON f.day IS NOT NULL
$$;
REVOKE ALL ON FUNCTION platform_visit_days(date, date, uuid), platform_visit_stores(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_visit_days(date, date, uuid), platform_visit_stores(date, date) TO app_user;
