-- Cobrança da mensalidade dos lojistas (Calebe Pay). Nasce desligada: o super admin liga cliente por cliente.
-- Tabelas da plataforma, como platform_settings: sem RLS; as rotas do lojista filtram sempre pelo tenant da sessão.
CREATE TABLE billing_accounts (
  tenant_id      uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled        boolean NOT NULL DEFAULT false,
  due_day        int NOT NULL DEFAULT 10 CHECK (due_day BETWEEN 1 AND 31),   -- mês curto: último dia
  next_due_date  date,                                                       -- vencimento da próxima fatura a gerar
  -- quem paga: o Calebe Pay exige tudo isto para Pix e boleto
  legal_name     text,
  document       text,
  email          text,
  phone          text,
  zip_code       text,
  street         text,
  number         text,
  complement     text,
  district       text,
  city           text,
  state          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT enabled OR next_due_date IS NOT NULL)
);
CREATE TRIGGER billing_accounts_updated BEFORE UPDATE ON billing_accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE billing_invoices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number          int GENERATED ALWAYS AS IDENTITY UNIQUE,
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind            text NOT NULL DEFAULT 'monthly' CHECK (kind IN ('monthly', 'single')),
  description     text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 120),
  due_date        date NOT NULL,
  amount_cents    int NOT NULL CHECK (amount_cents > 0),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'cancelled')),
  paid_at         timestamptz,
  paid_with       text CHECK (paid_with IN ('pix', 'boleto', 'credit_card', 'manual')),
  note            text,
  -- cobrança no Calebe Pay
  livemode        boolean,                       -- false: chave de teste, nenhum dinheiro de verdade
  attempt         int NOT NULL DEFAULT 0,
  checkout_id     text,
  checkout_url    text,
  checkout_until  date,
  transaction_id  text,
  charge_method   text,
  charge_status   text,
  document_url    text,
  synced_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'paid') = (paid_at IS NOT NULL))
);
CREATE TRIGGER billing_invoices_updated BEFORE UPDATE ON billing_invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- uma mensalidade por vencimento (cancelada não conta)
CREATE UNIQUE INDEX billing_invoices_monthly ON billing_invoices (tenant_id, due_date) WHERE kind = 'monthly' AND status <> 'cancelled';
CREATE INDEX billing_invoices_tenant ON billing_invoices (tenant_id, due_date DESC);
CREATE INDEX billing_invoices_open ON billing_invoices (due_date) WHERE status = 'open';

GRANT SELECT, INSERT, UPDATE, DELETE ON billing_accounts, billing_invoices TO app_user;
