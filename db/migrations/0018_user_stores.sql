-- Equipe por loja: cada usuário pode ter acesso a todas as lojas ou só a algumas.
-- Ex.: Maria cuida da Loja 1 e José da Loja 2; um não vê pedidos, cardápio nem relatórios da loja do outro.
ALTER TABLE users ADD COLUMN all_stores boolean NOT NULL DEFAULT true;

CREATE TABLE user_stores (
  tenant_id  uuid NOT NULL,
  user_id    uuid NOT NULL,
  store_id   uuid NOT NULL,
  PRIMARY KEY (user_id, store_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON user_stores (store_id);

ALTER TABLE user_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_stores FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON user_stores
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Lojas que a sessão pode ver: app.store_ids = "id1,id2" (vazio = todas, ex.: dono e catálogo público).
-- Política RESTRITIVA: soma-se à de isolamento entre clientes (as duas precisam deixar).
CREATE FUNCTION app_store_allowed(sid uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.store_ids', true), '') IS NULL
      OR sid = ANY (string_to_array(current_setting('app.store_ids', true), ',')::uuid[])
$$;
GRANT EXECUTE ON FUNCTION app_store_allowed(uuid) TO app_user;

CREATE POLICY store_scope ON stores AS RESTRICTIVE
  USING (app_store_allowed(id)) WITH CHECK (app_store_allowed(id));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'categories', 'products', 'option_groups', 'orders', 'deliveries', 'delivery_neighborhoods',
    'store_opening_hours', 'store_special_hours', 'store_integrations', 'store_order_counters',
    'courier_stores', 'courier_payments'
  ] LOOP
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id))', t);
  END LOOP;
END $$;
