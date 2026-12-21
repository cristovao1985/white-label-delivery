-- Fila de entregadores na loja e chamada pelo app.
--
-- Fila: quem tocou em "Cheguei na loja" (ou a loja marcou) espera a vez pela ordem de chegada.
-- Sai da fila quando recebe uma rota, quando sai pelo app ou quando a loja tira.
CREATE TABLE courier_queue (
  courier_id  uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id    uuid NOT NULL,
  arrived_at  timestamptz NOT NULL DEFAULT now(),
  source      text NOT NULL CHECK (source IN ('app', 'panel')),
  marked_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX courier_queue_store_idx ON courier_queue (store_id, arrived_at);
ALTER TABLE courier_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE courier_queue FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON courier_queue
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON courier_queue TO app_user;

-- Chamada: a loja chama, o entregador aceita ou recusa no app.
-- Sem resposta ou recusa em chamada pela fila (auto): a mesma chamada (chain_id) passa para o próximo.
CREATE TABLE courier_calls (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id     uuid NOT NULL,
  courier_id   uuid NOT NULL,
  chain_id     uuid NOT NULL,
  auto         boolean NOT NULL DEFAULT true,
  status       text NOT NULL DEFAULT 'ringing' CHECK (status IN ('ringing', 'accepted', 'refused', 'expired', 'cancelled', 'done')),
  order_ids    uuid[] NOT NULL DEFAULT '{}',
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  answered_at  timestamptz,
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores (tenant_id, id) ON DELETE CASCADE
);
-- uma chamada aberta por entregador
CREATE UNIQUE INDEX courier_calls_open_uq ON courier_calls (courier_id) WHERE status IN ('ringing', 'accepted');
CREATE INDEX courier_calls_store_idx ON courier_calls (store_id, created_at DESC);
CREATE INDEX courier_calls_ringing_idx ON courier_calls (expires_at) WHERE status = 'ringing';
ALTER TABLE courier_calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE courier_calls FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON courier_calls
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON courier_calls TO app_user;

-- Recebeu uma rota (por qualquer tela ou integração): sai da fila e a chamada aceita termina.
CREATE FUNCTION courier_left_for_route() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.courier_id IS NOT NULL AND NEW.status IN ('assigned', 'on_route')
     AND (TG_OP = 'INSERT' OR OLD.courier_id IS DISTINCT FROM NEW.courier_id OR OLD.status IS DISTINCT FROM NEW.status) THEN
    DELETE FROM courier_queue WHERE courier_id = NEW.courier_id;
    UPDATE courier_calls SET status = 'done' WHERE courier_id = NEW.courier_id AND status IN ('ringing', 'accepted');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER deliveries_courier_left
  AFTER INSERT OR UPDATE OF courier_id, status ON deliveries
  FOR EACH ROW EXECUTE FUNCTION courier_left_for_route();

-- Chamadas sem resposta: roda de tempos em tempos para todas as lojas (por isso SECURITY DEFINER).
-- Só marca as vencidas e devolve quais eram; o resto (fim da fila, próximo) a API faz por loja.
CREATE FUNCTION expire_courier_calls() RETURNS TABLE (id uuid, tenant_id uuid)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  UPDATE courier_calls c SET status = 'expired', answered_at = now()
   WHERE c.status = 'ringing' AND c.expires_at <= now()
  RETURNING c.id, c.tenant_id
$$;
REVOKE ALL ON FUNCTION expire_courier_calls() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION expire_courier_calls() TO app_user;

-- Aviso de chamada no celular do entregador (Web Push), por conta do app (vale para todas as lojas dele).
CREATE TABLE courier_push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES courier_accounts(id) ON DELETE CASCADE,
  endpoint    text NOT NULL UNIQUE,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX courier_push_account_idx ON courier_push_subscriptions (account_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON courier_push_subscriptions TO app_user;
