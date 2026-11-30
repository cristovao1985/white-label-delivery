-- Pagamentos aos entregadores (fechamento do dia, da semana ou do mês).
-- Cada entrega paga aponta para o pagamento; assim o próximo acerto só mostra o que está pendente.
CREATE TABLE courier_payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL,
  courier_id          uuid NOT NULL,
  store_id            uuid REFERENCES stores(id) ON DELETE SET NULL, -- null = todas as lojas
  period_start        date NOT NULL,
  period_end          date NOT NULL,
  deliveries          int  NOT NULL DEFAULT 0,
  delivery_fees_cents int  NOT NULL DEFAULT 0,  -- soma do valor por entrega (fixo ou %)
  daily_cents         int  NOT NULL DEFAULT 0,  -- diárias
  adjustment_cents    int  NOT NULL DEFAULT 0,  -- bônus (+) ou desconto (-)
  total_cents         int  NOT NULL,
  days                date[] NOT NULL DEFAULT '{}', -- dias pagos como diária (evita pagar o mesmo dia duas vezes)
  notes               text,
  paid_by             uuid REFERENCES users(id) ON DELETE SET NULL,
  paid_at             timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers(tenant_id, id) ON DELETE RESTRICT,
  CHECK (period_end >= period_start)
);
CREATE INDEX ON courier_payments (courier_id, paid_at DESC);

ALTER TABLE delivery_orders ADD COLUMN payment_id uuid REFERENCES courier_payments(id) ON DELETE SET NULL;
CREATE INDEX ON delivery_orders (payment_id);

ALTER TABLE courier_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE courier_payments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON courier_payments
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON courier_payments TO app_user;
