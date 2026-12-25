-- Revenda: o revendedor cadastra e cuida dos próprios clientes; o super admin define o mínimo e a comissão.
-- Só registra valores (mensalidade por loja): ainda não há cobrança.
CREATE TABLE platform_settings (
  id                         boolean PRIMARY KEY DEFAULT true CHECK (id),  -- uma linha só
  direct_price_cents         int NOT NULL DEFAULT 0 CHECK (direct_price_cents >= 0),         -- cliente direto, por loja
  reseller_min_price_cents   int NOT NULL DEFAULT 0 CHECK (reseller_min_price_cents >= 0),   -- mínimo do revendedor, por loja
  reseller_commission_bps    int NOT NULL DEFAULT 0 CHECK (reseller_commission_bps BETWEEN 0 AND 10000), -- 1000 = 10%
  updated_at                 timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_settings DEFAULT VALUES;

CREATE TABLE resellers (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  email                 citext NOT NULL UNIQUE,
  phone                 text,
  document              text,
  notes                 text,
  password_hash         text NOT NULL,
  must_change_password  boolean NOT NULL DEFAULT true,
  session_version       int NOT NULL DEFAULT 1,             -- senha nova derruba as sessões abertas
  min_price_cents       int CHECK (min_price_cents >= 0),   -- null: vale o padrão
  commission_bps        int CHECK (commission_bps BETWEEN 0 AND 10000),
  is_active             boolean NOT NULL DEFAULT true,
  last_login_at         timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER resellers_updated BEFORE UPDATE ON resellers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE tenants
  ADD COLUMN reseller_id uuid REFERENCES resellers(id) ON DELETE SET NULL,
  ADD COLUMN monthly_price_cents int CHECK (monthly_price_cents >= 0),   -- por loja; null: vale o padrão
  ADD COLUMN platform_blocked boolean NOT NULL DEFAULT false;            -- desativado pelo super admin: o revendedor não reativa
UPDATE tenants SET platform_blocked = true WHERE NOT is_active;
CREATE INDEX tenants_reseller_idx ON tenants (reseller_id) WHERE reseller_id IS NOT NULL;

-- acesso de suporte também do revendedor (só aos clientes dele)
ALTER TABLE platform_access_log ALTER COLUMN admin_id DROP NOT NULL;
ALTER TABLE platform_access_log ADD COLUMN reseller_id uuid REFERENCES resellers(id) ON DELETE CASCADE;
ALTER TABLE platform_access_log ADD CONSTRAINT platform_access_log_who CHECK (num_nonnulls(admin_id, reseller_id) = 1);

GRANT SELECT, INSERT, UPDATE, DELETE ON platform_settings, resellers TO app_user;
