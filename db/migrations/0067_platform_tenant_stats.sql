-- Super admin: movimento de cada cliente (lojas, pedidos dos últimos 30 dias, último pedido) e o que
-- está liberado. Só números; roda como dono das tabelas porque atravessa os clientes (RLS).
CREATE FUNCTION platform_tenant_stats()
RETURNS TABLE (tenant_id uuid, stores int, orders_30d int, last_order_at timestamptz, modules text[], city text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id,
         (SELECT count(*)::int FROM stores s WHERE s.tenant_id = t.id AND s.is_active),
         coalesce(o.n, 0),
         o.last_at,
         coalesce(m.list, '{}'),
         c.city, c.state
  FROM tenants t
  LEFT JOIN LATERAL (
    SELECT s.city::text, s.state::text FROM stores s WHERE s.tenant_id = t.id ORDER BY s.is_active DESC, s.created_at LIMIT 1
  ) c ON true
  LEFT JOIN (
    SELECT o.tenant_id,
           (count(*) FILTER (WHERE o.created_at > now() - interval '30 days'))::int AS n,
           max(o.created_at) AS last_at
    FROM orders o WHERE o.status <> 'cancelled' GROUP BY o.tenant_id
  ) o ON o.tenant_id = t.id
  LEFT JOIN (
    SELECT a.tenant_id, array_agg(DISTINCT x.name ORDER BY x.name) AS list
    FROM store_integration_access a
    CROSS JOIN LATERAL (VALUES ('ifood', a.ifood), ('quero', a.quero), ('ninetyNine', a.ninety_nine), ('base87', a.base87),
                               ('kds', a.kds), ('totem', a.totem), ('paperTab', a.paper_tab), ('tv', a.tv)) x(name, enabled)
    WHERE x.enabled GROUP BY a.tenant_id
  ) m ON m.tenant_id = t.id
$$;
REVOKE ALL ON FUNCTION platform_tenant_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_tenant_stats() TO app_user;
