-- Integração com o Quero Delivery: pedidos chegam por consulta periódica (polling) e os status
-- da loja voltam para a Quero (aceito, enviado/pronto, concluído, cancelado).
--
-- As três tabelas ficam SEM RLS: o leitor de eventos e o envio de status rodam no servidor, para
-- todas as lojas com a integração ligada. O painel só as lê filtrando pelo negócio do usuário.

-- Uma integração por loja (placeId + token fornecidos pela Quero).
CREATE TABLE quero_integrations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id      uuid NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
  environment   text NOT NULL DEFAULT 'production' CHECK (environment IN ('stage', 'production')),
  place_id      text NOT NULL CHECK (place_id ~ '^[0-9a-f]{24}$'),
  token         text NOT NULL,             -- nunca volta para o navegador
  is_active     boolean NOT NULL DEFAULT true,
  auto_accept   boolean NOT NULL DEFAULT false, -- pedido já entra em preparo (e é aceito na Quero)
  last_poll_at  timestamptz,
  last_ok_at    timestamptz,
  last_error    text,
  last_error_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
-- o mesmo place não pode estar ligado a duas lojas no mesmo ambiente
CREATE UNIQUE INDEX quero_integrations_place_uq ON quero_integrations (environment, place_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON quero_integrations TO app_user;

-- Pedido da Quero <-> pedido daqui, e o que já foi avisado para a Quero.
CREATE TABLE quero_orders (
  order_id        uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  integration_id  uuid NOT NULL REFERENCES quero_integrations(id) ON DELETE CASCADE,
  quero_order_id  text NOT NULL,
  delivered_by    text,                    -- MERCHANT (a loja entrega) ou MARKETPLACE (a Quero entrega)
  confirmed_at    timestamptz,             -- avisado: aceito
  dispatched_at   timestamptz,             -- avisado: enviado (entrega) ou pronto para retirada
  completed_at    timestamptz,             -- avisado: concluído
  cancelled_at    timestamptz,             -- avisado (ou veio da Quero): cancelado
  sync_pending    boolean NOT NULL DEFAULT false,
  sync_attempts   int NOT NULL DEFAULT 0,
  next_sync_at    timestamptz,
  last_error      text,
  raw             jsonb,                   -- pedido como veio da Quero (conferência)
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (integration_id, quero_order_id)
);
CREATE INDEX quero_orders_sync_idx ON quero_orders (next_sync_at) WHERE sync_pending;
GRANT SELECT, INSERT, UPDATE, DELETE ON quero_orders TO app_user;

-- Eventos já tratados (a Quero pode repetir o mesmo evento até receber a confirmação).
CREATE TABLE quero_events (
  integration_id  uuid NOT NULL REFERENCES quero_integrations(id) ON DELETE CASCADE,
  event_key       text NOT NULL,
  quero_order_id  text,
  event_type      text,
  payload         jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (integration_id, event_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON quero_events TO app_user;

-- Toda mudança de status de um pedido da Quero (painel, entregador, rota...) agenda o aviso.
-- O próprio leitor de eventos desliga com app.quero_sync = 'off' (ex.: cancelado pela Quero).
CREATE FUNCTION quero_order_status_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(current_setting('app.quero_sync', true), '') <> 'off' THEN
    UPDATE quero_orders
       SET sync_pending = true, sync_attempts = 0, next_sync_at = now(), last_error = NULL
     WHERE order_id = NEW.id;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER orders_quero_sync AFTER UPDATE OF status ON orders
  FOR EACH ROW WHEN (NEW.channel = 'quero' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION quero_order_status_changed();
