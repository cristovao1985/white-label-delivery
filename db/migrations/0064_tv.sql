-- Oxe TV (mídia indoor): a TV do salão passa produtos do cardápio e artes da loja, e avisa os
-- pedidos prontos. É mais um tipo de tela conectada por código e um recurso liberado pelo
-- administrador da plataforma, loja por loja.
ALTER TABLE store_integration_access ADD COLUMN tv boolean NOT NULL DEFAULT false;

ALTER TABLE kitchen_devices DROP CONSTRAINT kitchen_devices_kind_check;
ALTER TABLE kitchen_devices ADD CONSTRAINT kitchen_devices_kind_check CHECK (kind IN ('kitchen', 'totem', 'tv'));
-- TV pendurada em pé: o aparelho continua mandando a imagem deitada, então a tela gira sozinha
ALTER TABLE kitchen_devices ADD COLUMN rotation smallint NOT NULL DEFAULT 0 CHECK (rotation IN (0, 90, 270));
-- TV e totem: mostra os pedidos prontos para retirar
ALTER TABLE kitchen_devices ADD COLUMN show_ready boolean NOT NULL DEFAULT true;

CREATE TABLE tv_settings (
  store_id    uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- auto: o sistema escolhe (promoções e mais pedidos primeiro); chosen: só os da lista; off: só as artes
  products    text NOT NULL DEFAULT 'auto' CHECK (products IN ('auto', 'chosen', 'off')),
  seconds     int NOT NULL DEFAULT 10 CHECK (seconds BETWEEN 4 AND 120),
  show_price  boolean NOT NULL DEFAULT true,
  show_qr     boolean NOT NULL DEFAULT true,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- programação: cada linha é uma arte enviada ou um produto escolhido
CREATE TABLE tv_slides (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id    uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  product_id  uuid,
  image       text,
  title       text NOT NULL DEFAULT '' CHECK (char_length(title) <= 80),
  -- vazio = o tempo padrão da loja
  seconds     int CHECK (seconds BETWEEN 4 AND 120),
  -- 0 = domingo; faixa de horário no relógio da loja (pode passar da meia-noite)
  days        int[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}',
  from_time   text CHECK (from_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  to_time     text CHECK (to_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  is_active   boolean NOT NULL DEFAULT true,
  sort_order  int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (store_id, product_id),
  CHECK ((product_id IS NULL) <> (image IS NULL)),
  CHECK ((from_time IS NULL) = (to_time IS NULL))
);
CREATE INDEX ON tv_slides (store_id, sort_order);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tv_settings', 'tv_slides'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;
