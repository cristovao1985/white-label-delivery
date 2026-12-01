-- Cupons de desconto do catálogo.
-- Uso por cliente é contado pelo telefone do pedido (o catálogo não tem login).

CREATE TYPE coupon_type AS ENUM ('percent', 'fixed', 'free_delivery');

CREATE TABLE coupons (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code                 text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{3,30}$'),   -- sempre em maiúsculas
  description          text CHECK (char_length(description) <= 140),       -- aparece para o cliente
  type                 coupon_type NOT NULL,
  -- percent: 1 a 100 (%) · fixed: centavos · free_delivery: não usa
  value                int NOT NULL DEFAULT 0 CHECK (value >= 0),
  max_discount_cents   int CHECK (max_discount_cents > 0),                 -- teto do percentual
  min_order_cents      int NOT NULL DEFAULT 0 CHECK (min_order_cents >= 0),
  starts_at            timestamptz,
  ends_at              timestamptz,
  usage_limit          int CHECK (usage_limit > 0),                        -- total de usos (vazio = sem limite)
  per_customer_limit   int CHECK (per_customer_limit > 0),                 -- usos por telefone (vazio = sem limite)
  first_order_only     boolean NOT NULL DEFAULT false,
  store_ids            uuid[],                                             -- vazio = todas as lojas
  is_public            boolean NOT NULL DEFAULT false,                     -- mostrar no catálogo
  is_active            boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK (type <> 'percent' OR value BETWEEN 1 AND 100),
  CHECK (type <> 'fixed' OR value > 0),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);
CREATE TRIGGER coupons_updated BEFORE UPDATE ON coupons FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE coupons FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON coupons
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Cupom usado no pedido (o código fica guardado mesmo se o cupom for apagado)
ALTER TABLE orders ADD COLUMN coupon_id uuid;
ALTER TABLE orders ADD COLUMN coupon_code text;
ALTER TABLE orders ADD CONSTRAINT orders_coupon_fk FOREIGN KEY (tenant_id, coupon_id) REFERENCES coupons (tenant_id, id) ON DELETE SET NULL (coupon_id);
CREATE INDEX orders_coupon_idx ON orders (coupon_id) WHERE coupon_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON coupons TO app_user;
