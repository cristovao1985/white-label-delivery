-- Avaliação depois da entrega, pedido agendado e cartão fidelidade.

-- ------------------------------------------------------------ avaliação
-- O cliente dá de 1 a 5 estrelas (e um comentário opcional) no acompanhamento do pedido concluído.
-- Só a loja vê: não há página pública de avaliações.
CREATE TABLE order_reviews (
  order_id    uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id    uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  rating      smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     text CHECK (char_length(comment) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX order_reviews_store_idx ON order_reviews (store_id, created_at DESC);

ALTER TABLE order_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_reviews
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON order_reviews TO app_user;

-- ------------------------------------------------------- pedido agendado
-- A loja escolhe se aceita. O cliente escolhe dia e horário dentro do funcionamento
-- (dá para agendar mesmo com a loja fechada agora).
ALTER TABLE stores ADD COLUMN accepts_scheduled boolean NOT NULL DEFAULT false;
-- horário em que o cliente quer receber (entrega) ou retirar; vazio = o quanto antes
ALTER TABLE orders ADD COLUMN scheduled_for timestamptz;

-- ------------------------------------------------------ cartão fidelidade
-- Um programa por marca: a cada N pedidos concluídos, o cliente ganha R$ X de desconto.
-- Os selos são contados pelos pedidos do telefone (o catálogo não tem login): nada a mais para guardar.
CREATE TABLE loyalty_programs (
  tenant_id        uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  is_active        boolean NOT NULL DEFAULT true,
  orders_required  int NOT NULL CHECK (orders_required BETWEEN 2 AND 50),
  reward_cents     int NOT NULL CHECK (reward_cents > 0),
  -- pedido abaixo disso não ganha selo (evita "10 latinhas = 1 pizza")
  min_order_cents  int NOT NULL DEFAULT 0 CHECK (min_order_cents >= 0),
  -- só contam os pedidos feitos depois que o programa começou
  starts_at        timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER loyalty_programs_updated BEFORE UPDATE ON loyalty_programs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE loyalty_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_programs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON loyalty_programs
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE ON loyalty_programs TO app_user;

-- o pedido usou a recompensa (o valor dela está em discount_cents)
ALTER TABLE orders ADD COLUMN loyalty_reward boolean NOT NULL DEFAULT false;
CREATE INDEX orders_customer_phone_idx ON orders (tenant_id, customer_phone) WHERE customer_phone IS NOT NULL;
