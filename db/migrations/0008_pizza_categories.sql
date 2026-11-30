-- Categoria do tipo "pizza": tamanhos definidos na categoria, preço de cada sabor por tamanho,
-- meio a meio e bordas/adicionais compartilhados pela categoria (com preço por tamanho).

CREATE TYPE category_kind AS ENUM ('standard', 'pizza');
CREATE TYPE pizza_pricing AS ENUM ('highest', 'average');

ALTER TABLE categories ADD COLUMN kind category_kind NOT NULL DEFAULT 'standard';

-- Regra de preço da pizza com mais de um sabor
ALTER TABLE stores ADD COLUMN pizza_pricing pizza_pricing NOT NULL DEFAULT 'highest';

-- Tamanhos da categoria (Pequena, Média, Grande…)
CREATE TABLE category_sizes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL,
  category_id  uuid NOT NULL,
  name         text NOT NULL,
  slices       smallint CHECK (slices BETWEEN 1 AND 64),
  max_flavors  smallint NOT NULL DEFAULT 1 CHECK (max_flavors BETWEEN 1 AND 4),
  sort_order   int NOT NULL DEFAULT 0,
  FOREIGN KEY (tenant_id, category_id) REFERENCES categories(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, id)
);
CREATE INDEX ON category_sizes (category_id, sort_order);

-- Preço de cada sabor (produto) em cada tamanho. Sem linha = sabor não vendido nesse tamanho.
CREATE TABLE product_size_prices (
  tenant_id    uuid NOT NULL,
  product_id   uuid NOT NULL,
  size_id      uuid NOT NULL,
  price_cents  int NOT NULL CHECK (price_cents >= 0),
  PRIMARY KEY (product_id, size_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, size_id) REFERENCES category_sizes(tenant_id, id) ON DELETE CASCADE
);

-- Grupos de complementos da categoria inteira (bordas, adicionais) — valem para todo sabor
CREATE TABLE category_option_groups (
  tenant_id    uuid NOT NULL,
  category_id  uuid NOT NULL,
  group_id     uuid NOT NULL,
  sort_order   int NOT NULL DEFAULT 0,
  PRIMARY KEY (category_id, group_id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES categories(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, group_id) REFERENCES option_groups(tenant_id, id) ON DELETE CASCADE
);

-- Preço da opção por tamanho (ex.: borda R$ 8 na média, R$ 12 na grande). Sem linha = preço normal da opção.
ALTER TABLE options ADD CONSTRAINT options_tenant_id_key UNIQUE (tenant_id, id);
CREATE TABLE option_size_prices (
  tenant_id    uuid NOT NULL,
  option_id    uuid NOT NULL,
  size_id      uuid NOT NULL,
  price_cents  int NOT NULL CHECK (price_cents >= 0),
  PRIMARY KEY (option_id, size_id),
  FOREIGN KEY (tenant_id, option_id) REFERENCES options(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, size_id) REFERENCES category_sizes(tenant_id, id) ON DELETE CASCADE
);

-- Item de pedido que é pizza montada: guarda a montagem para reabrir na edição
-- { "categoryId": "...", "sizeId": "...", "flavorIds": ["...", "..."] }
ALTER TABLE order_items ADD COLUMN pizza jsonb;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['category_sizes','product_size_prices','category_option_groups','option_size_prices'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING      (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)
         WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;
