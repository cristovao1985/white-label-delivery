-- Conta de fiado sem pedido: dívida do caderno, cobrança avulsa e vale (adiantamento).
--   debt:    só soma na conta; não mexe em faturamento nem caixa.
--   advance: a loja entregou dinheiro. Em dinheiro, sai da gaveta como sangria do caixa do dia.
CREATE TABLE tab_charges (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  store_id      uuid NOT NULL,
  customer_id   uuid NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('debt', 'advance')),
  amount_cents  int  NOT NULL CHECK (amount_cents > 0),
  description   text CHECK (char_length(description) <= 120),
  occurred_at   timestamptz NOT NULL DEFAULT now(),                          -- quando a dívida foi feita
  register_id   uuid REFERENCES cash_registers(id) ON DELETE SET NULL,
  movement_id   uuid REFERENCES cash_movements(id) ON DELETE SET NULL,       -- vale em dinheiro: a sangria lançada
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON tab_charges (customer_id, store_id);
CREATE INDEX ON tab_charges (store_id, occurred_at);
CREATE INDEX ON tab_charges (movement_id) WHERE movement_id IS NOT NULL;

-- quanto de cada recebimento quitou cada lançamento (o par de tab_payment_orders)
CREATE TABLE tab_payment_charges (
  payment_id    uuid NOT NULL REFERENCES tab_payments(id) ON DELETE CASCADE,
  tenant_id     uuid NOT NULL,
  store_id      uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  charge_id     uuid NOT NULL,
  amount_cents  int  NOT NULL CHECK (amount_cents > 0),
  PRIMARY KEY (payment_id, charge_id),
  FOREIGN KEY (tenant_id, charge_id) REFERENCES tab_charges(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON tab_payment_charges (charge_id);

ALTER TABLE cash_movements DROP CONSTRAINT IF EXISTS cash_movements_category_check;
ALTER TABLE cash_movements ADD CONSTRAINT cash_movements_category_check
  CHECK (category IN ('courier', 'waiter', 'supplier', 'expense', 'owner', 'change', 'tab', 'advance', 'other'));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tab_charges', 'tab_payment_charges'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;
