-- Aviso de pedido novo no celular da equipe, mesmo com a tela bloqueada (Web Push), por loja e aparelho.
CREATE TABLE staff_push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id    uuid NOT NULL,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    text NOT NULL CHECK (endpoint ~ '^https://' AND char_length(endpoint) <= 1000),
  p256dh      text NOT NULL CHECK (char_length(p256dh) <= 200),
  auth        text NOT NULL CHECK (char_length(auth) <= 100),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, endpoint),
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX staff_push_endpoint_idx ON staff_push_subscriptions (endpoint);

-- Pedido já avisado: com mais de uma instância da API, só uma manda.
CREATE TABLE staff_push_sent (
  order_id    uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id    uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders (tenant_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['staff_push_subscriptions', 'staff_push_sent'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;

-- O aparelho é de quem entrou por último: ao ligar o aviso, sai de qualquer outro usuário (até de outro cliente).
-- Quem chama precisa conhecer o endereço do aparelho, que só ele tem.
CREATE FUNCTION release_staff_push(p_endpoint text, p_keep_user uuid) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM staff_push_subscriptions WHERE endpoint = p_endpoint AND user_id <> p_keep_user
$$;
REVOKE ALL ON FUNCTION release_staff_push(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION release_staff_push(text, uuid) TO app_user;
