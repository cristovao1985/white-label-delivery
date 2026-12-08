-- Caixa da loja: abertura (fundo de troco), sangrias/reforços e fechamento com a conferência do dinheiro.
-- Os pedidos do caixa são os feitos entre a abertura e o fechamento (não cancelados).
CREATE TABLE cash_registers (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL,
  store_id            uuid NOT NULL,
  opened_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  opened_at           timestamptz NOT NULL DEFAULT now(),
  opening_cents       int NOT NULL DEFAULT 0 CHECK (opening_cents >= 0),       -- fundo de troco
  opening_notes       text CHECK (char_length(opening_notes) <= 300),
  closed_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at           timestamptz,
  counted_cash_cents  int CHECK (counted_cash_cents >= 0),                      -- dinheiro contado na gaveta
  expected_cash_cents int,                                                      -- quanto deveria ter (no fechamento)
  summary             jsonb,                                                    -- retrato dos totais no fechamento
  closing_notes       text CHECK (char_length(closing_notes) <= 300),
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, id),
  CHECK (closed_at IS NULL OR closed_at >= opened_at),
  CHECK ((closed_at IS NULL) = (counted_cash_cents IS NULL))
);
-- um caixa aberto por loja
CREATE UNIQUE INDEX cash_registers_one_open ON cash_registers (store_id) WHERE closed_at IS NULL;
CREATE INDEX ON cash_registers (store_id, opened_at DESC);

-- Sangria (saiu dinheiro da gaveta: entregador, fornecedor, despesa, retirada) e reforço (entrou troco).
CREATE TABLE cash_movements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL,
  store_id     uuid NOT NULL,
  register_id  uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('withdrawal', 'deposit')),
  category     text NOT NULL CHECK (category IN ('courier', 'supplier', 'expense', 'owner', 'change', 'other')),
  amount_cents int  NOT NULL CHECK (amount_cents > 0),
  description  text CHECK (char_length(description) <= 200),
  courier_id   uuid REFERENCES couriers(id) ON DELETE SET NULL,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, register_id) REFERENCES cash_registers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON cash_movements (register_id, created_at);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cash_registers', 'cash_movements'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;
