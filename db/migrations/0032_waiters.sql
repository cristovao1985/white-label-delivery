-- Garçons e taxa de serviço (opcional por loja; desligado = nada muda).
--   use_waiters:          a loja usa garçons (campo Garçom no pedido de mesa, cadastro e acerto)
--   service_fee_percent:  taxa de serviço cobrada nos pedidos de mesa/comanda (null = não cobra)
--   waiter_pay_mode:      'service_fee' = o garçom recebe a taxa cobrada do cliente
--                         'commission'  = a loja paga um % do que o garçom vendeu
ALTER TABLE stores
  ADD COLUMN use_waiters boolean NOT NULL DEFAULT false,
  ADD COLUMN service_fee_percent numeric(4,2) CHECK (service_fee_percent > 0 AND service_fee_percent <= 30),
  ADD COLUMN waiter_pay_mode text NOT NULL DEFAULT 'service_fee' CHECK (waiter_pay_mode IN ('service_fee', 'commission'));

CREATE TABLE waiters (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL,
  store_id           uuid NOT NULL,
  name               text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  phone              text CHECK (phone ~ '^[0-9]{10,13}$'),
  commission_percent numeric(4,2) NOT NULL DEFAULT 10 CHECK (commission_percent >= 0 AND commission_percent <= 50),
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, id)
);
CREATE INDEX ON waiters (store_id, is_active);

-- Pagamento ao garçom (acerto do período). Os pedidos pagos apontam para ele.
CREATE TABLE waiter_payments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL,
  store_id          uuid NOT NULL,
  waiter_id         uuid NOT NULL,
  period_start      date NOT NULL,
  period_end        date NOT NULL,
  pay_mode          text NOT NULL CHECK (pay_mode IN ('service_fee', 'commission')),
  orders            int  NOT NULL DEFAULT 0,
  sales_cents       int  NOT NULL DEFAULT 0,  -- vendas dos pedidos (sem a taxa de serviço)
  amount_cents      int  NOT NULL DEFAULT 0,  -- taxa recebida ou comissão calculada
  adjustment_cents  int  NOT NULL DEFAULT 0,  -- bônus (+) ou desconto (-)
  total_cents       int  NOT NULL,
  cash_movement_id  uuid REFERENCES cash_movements(id) ON DELETE SET NULL, -- pago com dinheiro do caixa
  notes             text CHECK (char_length(notes) <= 300),
  paid_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  paid_at           timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, waiter_id) REFERENCES waiters(tenant_id, id) ON DELETE RESTRICT,
  CHECK (period_end >= period_start)
);
CREATE INDEX ON waiter_payments (waiter_id, paid_at DESC);

ALTER TABLE orders
  ADD COLUMN waiter_id uuid REFERENCES waiters(id) ON DELETE SET NULL,
  ADD COLUMN service_fee_cents int NOT NULL DEFAULT 0 CHECK (service_fee_cents >= 0),
  ADD COLUMN waiter_payment_id uuid REFERENCES waiter_payments(id) ON DELETE SET NULL;
CREATE INDEX ON orders (waiter_id, placed_at) WHERE waiter_id IS NOT NULL;

-- sangria de pagamento ao garçom
ALTER TABLE cash_movements DROP CONSTRAINT IF EXISTS cash_movements_category_check;
ALTER TABLE cash_movements ADD CONSTRAINT cash_movements_category_check
  CHECK (category IN ('courier', 'waiter', 'supplier', 'expense', 'owner', 'change', 'other'));
ALTER TABLE cash_movements ADD COLUMN waiter_id uuid REFERENCES waiters(id) ON DELETE SET NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['waiters', 'waiter_payments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;
