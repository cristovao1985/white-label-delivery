-- Aviso no celular do cliente quando o pedido muda (Web Push, padrão dos navegadores).
-- O cliente toca em "Avisar no celular" no acompanhamento: o navegador gera uma inscrição
-- e a API manda o aviso a cada etapa (em preparo, saiu para entrega, entregue...).

-- Chaves VAPID da plataforma (uma só, geradas pela API no primeiro uso)
CREATE TABLE push_config (
  id          int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  public_key  text NOT NULL,
  private_key text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON push_config TO app_user;

CREATE TABLE push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id    uuid NOT NULL,
  endpoint    text NOT NULL CHECK (endpoint ~ '^https://' AND char_length(endpoint) <= 1000),
  p256dh      text NOT NULL CHECK (char_length(p256dh) <= 200),
  auth        text NOT NULL CHECK (char_length(auth) <= 100),
  -- página que abre ao tocar no aviso (o acompanhamento do pedido)
  url         text NOT NULL CHECK (url ~ '^/' AND char_length(url) <= 300),
  -- última etapa avisada: evita aviso repetido (e duas instâncias da API avisando juntas)
  last_stage  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, endpoint),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX push_subscriptions_order_idx ON push_subscriptions (order_id);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON push_subscriptions
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON push_subscriptions TO app_user;

-- A rota do entregador saiu (ou mudou): avisa os pedidos dela pelo mesmo canal dos pedidos,
-- para o cliente receber "saiu para entrega" mesmo sem o pedido em si mudar.
CREATE FUNCTION notify_delivery_orders() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.departed_at IS DISTINCT FROM OLD.departed_at THEN
    PERFORM pg_notify(
      'order_events',
      json_build_object(
        'op', 'UPDATE',
        'tenantId', o.tenant_id,
        'storeId', o.store_id,
        'orderId', o.id,
        'number', o.number,
        'status', o.status,
        'channel', o.channel
      )::text
    )
    FROM delivery_orders x JOIN orders o ON o.id = x.order_id
    WHERE x.delivery_id = NEW.id;
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER deliveries_notify_orders
  AFTER UPDATE ON deliveries
  FOR EACH ROW EXECUTE FUNCTION notify_delivery_orders();

GRANT EXECUTE ON FUNCTION notify_delivery_orders() TO app_user;
