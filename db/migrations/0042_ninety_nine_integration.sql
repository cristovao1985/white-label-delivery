-- Integração com a 99Food: os pedidos chegam por webhook (a 99 chama a nossa API) e os status da
-- loja voltam para a 99 (aceito, pronto, entregue/retirado, cancelado).
--
-- O aplicativo da 99 é da plataforma (credenciais no ambiente do servidor: NINETY_NINE_APP_ID e
-- NINETY_NINE_APP_SECRET). Cada loja daqui é identificada na 99 pelo "app_shop_id", que por padrão
-- é o próprio id da loja. A 99 liga a loja dela ao nosso aplicativo com esse código.
-- Tabelas SEM RLS, como as do iFood e da Quero: o webhook e o envio rodam no servidor para todas as lojas.

ALTER TABLE store_integration_access ADD COLUMN ninety_nine boolean NOT NULL DEFAULT false;

CREATE TABLE ninety_nine_integrations (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id          uuid NOT NULL UNIQUE REFERENCES stores(id) ON DELETE CASCADE,
  app_shop_id       text NOT NULL UNIQUE,     -- o código desta loja no nosso aplicativo da 99
  shop_id           text,                     -- id da loja na 99 (inteiro de 64 bits, guardado como texto)
  shop_name         text,
  auth_token        text,
  token_expires_at  timestamptz,
  token_refresh_at  timestamptz,              -- a 99 só renova o token 2 min depois do último pedido de renovação
  is_active         boolean NOT NULL DEFAULT true,
  auto_accept       boolean NOT NULL DEFAULT false,
  last_event_at     timestamptz,
  last_ok_at        timestamptz,
  last_error        text,
  last_error_at     timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON ninety_nine_integrations TO app_user;

CREATE TABLE ninety_nine_orders (
  order_id                  uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  tenant_id                 uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  integration_id            uuid NOT NULL REFERENCES ninety_nine_integrations(id) ON DELETE CASCADE,
  nn_order_id               text NOT NULL UNIQUE,  -- order_id da 99 (inteiro de 64 bits, como texto)
  order_index               int,                   -- número curto do pedido na 99 (o entregador usa)
  delivery_type             int,                   -- 0 retirada, 1 entrega da 99, 2 entrega da loja
  fulfillment_mode          int,                   -- 0 entrega, 1 retirada
  handover_code             text,                  -- código para entregar ao entregador da 99
  takeaway_code             text,                  -- código que o cliente mostra na retirada
  virtual_phone             text,                  -- a 99 esconde o telefone: número virtual + ramal
  phone_locator             text,
  confirmed_at              timestamptz,           -- avisado: aceito
  ready_at                  timestamptz,           -- avisado: pronto
  delivered_at              timestamptz,           -- avisado: entregue (entrega da loja) ou retirado
  cancelled_at              timestamptz,           -- avisado (ou veio da 99): cancelado
  -- cliente pediu para cancelar: a loja aceita ou recusa
  cancel_apply_id           text,
  cancel_apply_reason       text,
  cancel_apply_until        timestamptz,
  cancel_apply_answered     text,                  -- 'accepted' | 'rejected' | 'expired'
  sync_pending              boolean NOT NULL DEFAULT false,
  sync_attempts             int NOT NULL DEFAULT 0,
  next_sync_at              timestamptz,
  last_error                text,
  raw                       jsonb,
  created_at                timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ninety_nine_orders_sync_idx ON ninety_nine_orders (next_sync_at) WHERE sync_pending;
GRANT SELECT, INSERT, UPDATE, DELETE ON ninety_nine_orders TO app_user;

-- Avisos recebidos (a 99 repete até receber errno 0). Guardados por alguns dias para suporte.
CREATE TABLE ninety_nine_events (
  id            bigserial PRIMARY KEY,
  body_hash     text NOT NULL UNIQUE,
  type          text,
  app_shop_id   text,
  nn_order_id   text,
  payload       jsonb,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON ninety_nine_events TO app_user;
GRANT USAGE ON SEQUENCE ninety_nine_events_id_seq TO app_user;

CREATE FUNCTION ninety_nine_order_status_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(current_setting('app.ninety_nine_sync', true), '') <> 'off' THEN
    UPDATE ninety_nine_orders
       SET sync_pending = true, sync_attempts = 0, next_sync_at = now(), last_error = NULL
     WHERE order_id = NEW.id;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER orders_ninety_nine_sync AFTER UPDATE OF status ON orders
  FOR EACH ROW WHEN (NEW.channel = 'ninety_nine_food' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION ninety_nine_order_status_changed();
