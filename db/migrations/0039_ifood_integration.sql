-- Integração com o iFood: pedidos chegam por consulta periódica (polling) e os status da loja
-- voltam para o iFood (aceito + preparo iniciado, saiu para entrega/pronto para retirada, cancelado).
--
-- O aplicativo do iFood é da plataforma (credenciais no ambiente do servidor: IFOOD_CLIENT_ID e
-- IFOOD_CLIENT_SECRET). Cada loja só informa o ID da loja no iFood (merchantId).
-- Tabelas SEM RLS, como as da Quero: o leitor e o envio rodam no servidor para todas as lojas.

CREATE TABLE ifood_integrations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id       uuid NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
  merchant_id    uuid NOT NULL UNIQUE,      -- a mesma loja do iFood não pode estar em duas lojas daqui
  merchant_name  text,
  is_active      boolean NOT NULL DEFAULT true,
  auto_accept    boolean NOT NULL DEFAULT false,
  last_poll_at   timestamptz,
  last_ok_at     timestamptz,
  last_error     text,
  last_error_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON ifood_integrations TO app_user;

CREATE TABLE ifood_orders (
  order_id                 uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  tenant_id                uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  integration_id           uuid NOT NULL REFERENCES ifood_integrations(id) ON DELETE CASCADE,
  ifood_order_id           uuid NOT NULL UNIQUE,
  delivered_by             text,             -- MERCHANT (a loja entrega) ou IFOOD
  pickup_code              text,             -- código para retirada/conferência
  phone_number             text,             -- o iFood esconde o telefone: 0800 dele + código localizador
  phone_localizer          text,
  phone_localizer_until    timestamptz,
  confirmed_at             timestamptz,      -- avisado: aceito
  preparation_started_at   timestamptz,      -- avisado: preparo iniciado
  dispatched_at            timestamptz,      -- avisado: saiu para entrega / pronto para retirada
  cancelled_at             timestamptz,      -- avisado (ou veio do iFood): cancelado
  -- cliente pediu para cancelar: a loja aceita ou recusa
  dispute_id               text,
  dispute_message          text,
  dispute_expires_at       timestamptz,
  dispute_answered         text,             -- 'accepted' | 'rejected' | 'expired'
  sync_pending             boolean NOT NULL DEFAULT false,
  sync_attempts            int NOT NULL DEFAULT 0,
  next_sync_at             timestamptz,
  last_error               text,
  raw                      jsonb,
  created_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ifood_orders_sync_idx ON ifood_orders (next_sync_at) WHERE sync_pending;
GRANT SELECT, INSERT, UPDATE, DELETE ON ifood_orders TO app_user;

-- Eventos já tratados (o iFood repete até receber a confirmação). O id do evento é único no iFood.
CREATE TABLE ifood_events (
  event_id        uuid PRIMARY KEY,
  merchant_id     uuid,
  ifood_order_id  uuid,
  code            text,
  payload         jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON ifood_events TO app_user;

CREATE FUNCTION ifood_order_status_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(current_setting('app.ifood_sync', true), '') <> 'off' THEN
    UPDATE ifood_orders
       SET sync_pending = true, sync_attempts = 0, next_sync_at = now(), last_error = NULL
     WHERE order_id = NEW.id;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER orders_ifood_sync AFTER UPDATE OF status ON orders
  FOR EACH ROW WHEN (NEW.channel = 'ifood' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION ifood_order_status_changed();
