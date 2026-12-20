-- Pedido de avaliação pelo WhatsApp quando o pedido é concluído.
-- A loja pode desligar em Lojas → Dados.
ALTER TABLE stores ADD COLUMN ask_review boolean NOT NULL DEFAULT true;

-- Cada pedido é pedido uma vez só, mesmo com o plugin aberto em dois computadores
-- ou se a loja reabrir e concluir de novo.
CREATE TABLE order_review_asks (
  order_id   uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asked_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders (tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE order_review_asks ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_review_asks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_review_asks
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON order_review_asks TO app_user;
