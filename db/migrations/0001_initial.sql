-- =====================================================================
-- Plataforma de Delivery White Label — Schema inicial (PostgreSQL 16+)
-- Multi-tenant: coluna tenant_id + Row Level Security
-- Valores monetários em centavos (integer) para evitar erro de arredondamento
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS postgis;    -- geolocalização
CREATE EXTENSION IF NOT EXISTS citext;     -- e-mail case-insensitive

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
CREATE TYPE user_role        AS ENUM ('owner', 'manager', 'attendant', 'kitchen');
CREATE TYPE order_channel    AS ENUM ('catalog', 'counter', 'ifood', 'ninety_nine_food', 'rappi', 'aiqfome', 'other');
CREATE TYPE order_type       AS ENUM ('delivery', 'pickup', 'dine_in');
-- Colunas do kanban: pedido -> fazendo -> entrega -> concluido | cancelado
CREATE TYPE order_status     AS ENUM ('placed', 'preparing', 'dispatch', 'completed', 'cancelled');
CREATE TYPE payment_method   AS ENUM ('cash', 'credit_card', 'debit_card', 'pix', 'voucher', 'online', 'marketplace');
CREATE TYPE delivery_status  AS ENUM ('waiting', 'assigned', 'on_route', 'delivered', 'failed');
CREATE TYPE vehicle_type     AS ENUM ('motorcycle', 'bicycle', 'car', 'on_foot');
CREATE TYPE courier_pay_type AS ENUM ('fixed_per_delivery', 'percent_of_fee', 'daily');

-- ---------------------------------------------------------------------
-- Função utilitária: updated_at automático
-- ---------------------------------------------------------------------
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- =====================================================================
-- TENANT (cliente white label) e branding
-- =====================================================================
CREATE TABLE tenants (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,                   -- nome da marca
  slug          text NOT NULL UNIQUE,            -- subdomínio: {slug}.suaplataforma.com.br
  custom_domain text UNIQUE,                     -- pizzariax.com.br
  document      text,                            -- CNPJ/CPF
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tenant_branding (
  tenant_id        uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  display_name     text NOT NULL,
  logo_url         text,
  favicon_url      text,
  cover_url        text,
  primary_color    text NOT NULL DEFAULT '#E53935' CHECK (primary_color   ~ '^#[0-9A-Fa-f]{6}$'),
  secondary_color  text NOT NULL DEFAULT '#212121' CHECK (secondary_color ~ '^#[0-9A-Fa-f]{6}$'),
  font_family      text,
  extra            jsonb NOT NULL DEFAULT '{}',  -- qualquer customização extra (textos, redes sociais, etc.)
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name          text NOT NULL,
  email         citext NOT NULL,
  password_hash text NOT NULL,
  role          user_role NOT NULL DEFAULT 'attendant',
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email)
);

-- =====================================================================
-- LOJAS
-- =====================================================================
CREATE TABLE stores (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name                   text NOT NULL,
  slug                   text NOT NULL,
  phone                  text,
  -- endereço
  zip_code               text NOT NULL,
  street                 text NOT NULL,
  number                 text NOT NULL,
  complement             text,
  neighborhood           text NOT NULL,
  city                   text NOT NULL,
  state                  char(2) NOT NULL,
  location               geography(Point, 4326) NOT NULL,   -- ST_MakePoint(lng, lat)
  timezone               text NOT NULL DEFAULT 'America/Sao_Paulo',
  -- operação
  accepts_delivery       boolean NOT NULL DEFAULT true,
  accepts_pickup         boolean NOT NULL DEFAULT true,
  accepts_dine_in        boolean NOT NULL DEFAULT false,
  delivery_time_min      int NOT NULL DEFAULT 30 CHECK (delivery_time_min >= 0),  -- minutos
  delivery_time_max      int NOT NULL DEFAULT 60,
  pickup_time_min        int NOT NULL DEFAULT 15,
  pickup_time_max        int NOT NULL DEFAULT 30,
  min_order_cents        int NOT NULL DEFAULT 0,
  is_paused              boolean NOT NULL DEFAULT false,     -- "fechar agora" manual
  is_active              boolean NOT NULL DEFAULT true,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, slug),
  UNIQUE (tenant_id, id),
  CHECK (delivery_time_max >= delivery_time_min),
  CHECK (pickup_time_max   >= pickup_time_min)
);
CREATE INDEX stores_location_gix ON stores USING gist (location);

-- Horários: vários turnos por dia (0 = domingo ... 6 = sábado)
CREATE TABLE store_opening_hours (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  store_id    uuid NOT NULL,
  weekday     smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  opens_at    time NOT NULL,
  closes_at   time NOT NULL,   -- se closes_at < opens_at, o turno vira a meia-noite
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON store_opening_hours (store_id, weekday);

-- Exceções: feriados, fechamentos ou horários especiais
CREATE TABLE store_special_hours (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  store_id    uuid NOT NULL,
  date        date NOT NULL,
  is_closed   boolean NOT NULL DEFAULT true,
  opens_at    time,
  closes_at   time,
  note        text,
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (store_id, date)
);

-- Bairros atendidos e taxa de entrega
CREATE TABLE delivery_neighborhoods (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  store_id         uuid NOT NULL,
  name             text NOT NULL,
  city             text NOT NULL,
  fee_cents        int  NOT NULL CHECK (fee_cents >= 0),
  min_order_cents  int,                        -- sobrescreve o mínimo da loja, se informado
  extra_time_min   int NOT NULL DEFAULT 0,     -- soma ao tempo de entrega da loja
  area             geography(MultiPolygon, 4326), -- opcional: polígono do bairro
  is_active        boolean NOT NULL DEFAULT true,
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (store_id, city, name)
);
CREATE INDEX delivery_neighborhoods_area_gix ON delivery_neighborhoods USING gist (area);

-- =====================================================================
-- CARDÁPIO
-- =====================================================================
CREATE TABLE categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  store_id    uuid NOT NULL,
  name        text NOT NULL,
  description text,
  sort_order  int NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, id)
);

CREATE TABLE products (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL,
  store_id          uuid NOT NULL,
  category_id       uuid NOT NULL,
  name              text NOT NULL,
  description       text,
  image_url         text,
  price_cents       int NOT NULL CHECK (price_cents >= 0),
  promo_price_cents int CHECK (promo_price_cents >= 0),
  sku               text,                         -- código interno / PDV
  serves            smallint,                     -- serve N pessoas
  show_in_catalog   boolean NOT NULL DEFAULT true, -- aparece no catálogo online
  is_available      boolean NOT NULL DEFAULT true, -- pausado por falta de estoque
  sort_order        int NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, store_id)    REFERENCES stores(tenant_id, id)     ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, category_id) REFERENCES categories(tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, id)
);
CREATE INDEX ON products (store_id, category_id, sort_order);

-- Grupo de complementos (ex.: "Escolha o tamanho", "Adicionais")
CREATE TABLE option_groups (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL,
  store_id    uuid NOT NULL,
  name        text NOT NULL,
  min_select  smallint NOT NULL DEFAULT 0 CHECK (min_select >= 0),  -- >0 = obrigatório
  max_select  smallint NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, id),
  CHECK (max_select >= min_select)
);

CREATE TABLE options (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL,
  group_id       uuid NOT NULL,
  name           text NOT NULL,
  description    text,
  price_cents    int NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  max_quantity   smallint NOT NULL DEFAULT 1 CHECK (max_quantity >= 1), -- ex.: até 3x bacon
  is_available   boolean NOT NULL DEFAULT true,
  sort_order     int NOT NULL DEFAULT 0,
  FOREIGN KEY (tenant_id, group_id) REFERENCES option_groups(tenant_id, id) ON DELETE CASCADE
);

-- Um grupo pode ser reutilizado em vários produtos
CREATE TABLE product_option_groups (
  tenant_id   uuid NOT NULL,
  product_id  uuid NOT NULL,
  group_id    uuid NOT NULL,
  sort_order  int NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, group_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id)      ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, group_id)   REFERENCES option_groups(tenant_id, id) ON DELETE CASCADE
);

-- =====================================================================
-- CLIENTES FINAIS
-- =====================================================================
CREATE TABLE customers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL,
  phone       text NOT NULL,
  email       citext,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, phone),
  UNIQUE (tenant_id, id)
);

CREATE TABLE customer_addresses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL,
  customer_id   uuid NOT NULL,
  label         text,              -- "Casa", "Trabalho"
  zip_code      text,
  street        text NOT NULL,
  number        text NOT NULL,
  complement    text,
  neighborhood  text NOT NULL,
  city          text NOT NULL,
  state         char(2) NOT NULL,
  reference     text,
  location      geography(Point, 4326),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE CASCADE
);

-- =====================================================================
-- ENTREGADORES
-- =====================================================================
CREATE TABLE couriers (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name           text NOT NULL,
  phone          text NOT NULL,
  document       text,
  vehicle        vehicle_type NOT NULL DEFAULT 'motorcycle',
  vehicle_plate  text,
  pay_type       courier_pay_type NOT NULL DEFAULT 'fixed_per_delivery',
  pay_value      int NOT NULL DEFAULT 0,   -- centavos (fixo/diária) ou % * 100 (percent_of_fee)
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE courier_stores (
  tenant_id   uuid NOT NULL,
  courier_id  uuid NOT NULL,
  store_id    uuid NOT NULL,
  PRIMARY KEY (courier_id, store_id),
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, store_id)   REFERENCES stores(tenant_id, id)   ON DELETE CASCADE
);

-- =====================================================================
-- INTEGRAÇÕES COM MARKETPLACES
-- =====================================================================
CREATE TABLE store_integrations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  store_id        uuid NOT NULL,
  channel         order_channel NOT NULL CHECK (channel NOT IN ('catalog', 'counter')),
  external_store_id text NOT NULL,           -- merchantId no iFood, etc.
  credentials     jsonb NOT NULL DEFAULT '{}', -- tokens: criptografar na aplicação antes de salvar
  auto_accept     boolean NOT NULL DEFAULT false,
  is_active       boolean NOT NULL DEFAULT true,
  last_sync_at    timestamptz,
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (store_id, channel),
  UNIQUE (channel, external_store_id)
);

-- Payload bruto recebido/enviado: auditoria e reprocessamento
CREATE TABLE integration_events (
  id              bigserial PRIMARY KEY,
  tenant_id       uuid NOT NULL,
  integration_id  uuid NOT NULL REFERENCES store_integrations(id) ON DELETE CASCADE,
  direction       text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  event_type      text NOT NULL,
  external_id     text,
  payload         jsonb NOT NULL,
  processed_at    timestamptz,
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON integration_events (integration_id, created_at DESC);
CREATE INDEX ON integration_events (created_at) WHERE processed_at IS NULL;

-- =====================================================================
-- PEDIDOS (todos os canais caem aqui -> kanban único)
-- =====================================================================
CREATE TABLE orders (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            uuid NOT NULL,
  store_id             uuid NOT NULL,
  number               int  NOT NULL,                 -- número curto exibido no card (#123)
  channel              order_channel NOT NULL DEFAULT 'catalog',
  external_id          text,                          -- id do pedido no marketplace
  external_display_id  text,                          -- código curto do marketplace
  type                 order_type NOT NULL,
  status               order_status NOT NULL DEFAULT 'placed',
  -- cliente (snapshot: marketplace nem sempre traz cadastro completo)
  customer_id          uuid,
  customer_name        text NOT NULL,
  customer_phone       text,
  -- entrega (snapshot do endereço)
  delivery_address     jsonb,
  delivery_location    geography(Point, 4326),
  neighborhood_id      uuid REFERENCES delivery_neighborhoods(id) ON DELETE SET NULL,
  table_label          text,                          -- consumo no local: mesa/comanda
  -- valores em centavos
  subtotal_cents       int NOT NULL DEFAULT 0,
  delivery_fee_cents   int NOT NULL DEFAULT 0,
  discount_cents       int NOT NULL DEFAULT 0,
  total_cents          int NOT NULL DEFAULT 0,
  payment_method       payment_method,
  change_for_cents     int,                           -- troco para
  is_paid              boolean NOT NULL DEFAULT false,
  notes                text,
  cancel_reason        text,
  estimated_ready_at   timestamptz,
  estimated_delivery_at timestamptz,
  -- marcos de tempo do kanban
  placed_at            timestamptz NOT NULL DEFAULT now(),
  preparing_at         timestamptz,
  dispatched_at        timestamptz,
  completed_at         timestamptz,
  cancelled_at         timestamptz,
  kanban_position      int NOT NULL DEFAULT 0,        -- ordem do card dentro da coluna
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, store_id)    REFERENCES stores(tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id),
  UNIQUE (tenant_id, id),
  UNIQUE (store_id, number),
  UNIQUE (store_id, channel, external_id),           -- evita pedido duplicado do marketplace
  CHECK (channel IN ('catalog', 'counter') OR external_id IS NOT NULL),
  CHECK (type <> 'delivery' OR delivery_address IS NOT NULL)
);
-- Consulta principal do kanban: pedidos ativos da loja por coluna
CREATE INDEX orders_kanban_idx ON orders (store_id, status, kanban_position)
  WHERE status IN ('placed', 'preparing', 'dispatch');
CREATE INDEX ON orders (store_id, placed_at DESC);

-- Numeração sequencial por loja (#1, #2...) sem corrida entre transações
CREATE TABLE store_order_counters (
  store_id    uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  last_number int NOT NULL DEFAULT 0
);

CREATE FUNCTION next_order_number(p_store_id uuid) RETURNS int LANGUAGE sql AS $$
  INSERT INTO store_order_counters (store_id, last_number) VALUES (p_store_id, 1)
  ON CONFLICT (store_id) DO UPDATE SET last_number = store_order_counters.last_number + 1
  RETURNING last_number;
$$;

CREATE TABLE order_items (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL,
  order_id           uuid NOT NULL,
  product_id         uuid REFERENCES products(id) ON DELETE SET NULL, -- null para item de marketplace sem vínculo
  external_code      text,                -- código do item no marketplace
  name               text NOT NULL,       -- snapshot
  unit_price_cents   int NOT NULL,        -- snapshot (produto + complementos)
  quantity           int NOT NULL CHECK (quantity > 0),
  total_cents        int NOT NULL,
  notes              text,                -- "sem cebola"
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, id)
);

CREATE TABLE order_item_options (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL,
  order_item_id    uuid NOT NULL,
  option_id        uuid REFERENCES options(id) ON DELETE SET NULL,
  group_name       text NOT NULL,         -- snapshot
  name             text NOT NULL,         -- snapshot
  unit_price_cents int NOT NULL,
  quantity         int NOT NULL DEFAULT 1 CHECK (quantity > 0),
  FOREIGN KEY (tenant_id, order_item_id) REFERENCES order_items(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE order_status_history (
  id          bigserial PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  order_id    uuid NOT NULL,
  from_status order_status,
  to_status   order_status NOT NULL,
  changed_by  uuid REFERENCES users(id) ON DELETE SET NULL,  -- null = sistema/marketplace
  reason      text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON order_status_history (order_id, created_at);

-- Registra histórico e marcos de tempo automaticamente a cada mudança de status
CREATE FUNCTION orders_status_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    CASE NEW.status
      WHEN 'preparing' THEN NEW.preparing_at  := COALESCE(NEW.preparing_at, now());
      WHEN 'dispatch'  THEN NEW.dispatched_at := COALESCE(NEW.dispatched_at, now());
      WHEN 'completed' THEN NEW.completed_at  := COALESCE(NEW.completed_at, now());
      WHEN 'cancelled' THEN NEW.cancelled_at  := COALESCE(NEW.cancelled_at, now());
      ELSE NULL;
    END CASE;
    INSERT INTO order_status_history (tenant_id, order_id, from_status, to_status, changed_by, reason)
    VALUES (NEW.tenant_id, NEW.id,
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END,
            NEW.status,
            NULLIF(current_setting('app.user_id', true), '')::uuid,
            CASE WHEN NEW.status = 'cancelled' THEN NEW.cancel_reason END);
  END IF;
  RETURN NEW;
END $$;
-- INSERT: AFTER, porque o histórico referencia o pedido por FK (placed_at já tem DEFAULT).
-- UPDATE: BEFORE, para conseguir preencher os timestamps de cada etapa.
CREATE TRIGGER orders_status_change_ins AFTER INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_status_change();
CREATE TRIGGER orders_status_change_upd BEFORE UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION orders_status_change();

-- =====================================================================
-- GERENCIAMENTO DE ENTREGAS
-- =====================================================================
-- Uma entrega (rota) pode levar vários pedidos
CREATE TABLE deliveries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL,
  store_id        uuid NOT NULL,
  courier_id      uuid,
  status          delivery_status NOT NULL DEFAULT 'waiting',
  courier_fee_cents int NOT NULL DEFAULT 0,   -- quanto pagar ao entregador por esta rota
  assigned_at     timestamptz,
  departed_at     timestamptz,
  finished_at     timestamptz,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, store_id)   REFERENCES stores(tenant_id, id),
  FOREIGN KEY (tenant_id, courier_id) REFERENCES couriers(tenant_id, id),
  UNIQUE (tenant_id, id)
);
CREATE INDEX ON deliveries (store_id, status);
CREATE INDEX ON deliveries (courier_id, created_at DESC);

CREATE TABLE delivery_orders (
  tenant_id     uuid NOT NULL,
  delivery_id   uuid NOT NULL,
  order_id      uuid NOT NULL,
  stop_sequence smallint NOT NULL DEFAULT 1,
  delivered_at  timestamptz,
  PRIMARY KEY (delivery_id, order_id),
  FOREIGN KEY (tenant_id, delivery_id) REFERENCES deliveries(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, order_id)    REFERENCES orders(tenant_id, id)     ON DELETE CASCADE
);
-- Um pedido só pode estar em uma entrega por vez
CREATE UNIQUE INDEX delivery_orders_order_uniq ON delivery_orders (order_id);

-- =====================================================================
-- updated_at triggers
-- =====================================================================
CREATE TRIGGER tenants_updated  BEFORE UPDATE ON tenants         FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER branding_updated BEFORE UPDATE ON tenant_branding FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER users_updated    BEFORE UPDATE ON users           FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER stores_updated   BEFORE UPDATE ON stores          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER products_updated BEFORE UPDATE ON products        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER orders_updated   BEFORE UPDATE ON orders          FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =====================================================================
-- ROW LEVEL SECURITY
-- A aplicação conecta com um role SEM bypassrls e executa, por transação:
--   SET LOCAL app.tenant_id = '<uuid do tenant>';
--   SET LOCAL app.user_id   = '<uuid do usuário>';   -- opcional
-- Rotinas da plataforma (admin, workers de marketplace) usam um role com BYPASSRLS.
-- =====================================================================
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'tenant_branding','users','stores','store_opening_hours','store_special_hours',
    'delivery_neighborhoods','categories','products','option_groups','options',
    'product_option_groups','customers','customer_addresses','couriers','courier_stores',
    'store_integrations','integration_events','orders','order_items','order_item_options',
    'order_status_history','deliveries','delivery_orders'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING      (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)
         WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
  END LOOP;
END $$;
