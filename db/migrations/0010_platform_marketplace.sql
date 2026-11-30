-- Plataforma: administradores, solicitações de cadastro (sem autocadastro) e marketplace.

CREATE EXTENSION IF NOT EXISTS unaccent;

-- ------------------------------------------------------------------
-- Administradores da plataforma (não pertencem a nenhum cliente)
-- ------------------------------------------------------------------
CREATE TABLE platform_admins (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  email          text NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  is_active      boolean NOT NULL DEFAULT true,
  last_login_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------
-- Solicitações de cadastro vindas da landing page
-- ------------------------------------------------------------------
CREATE TYPE signup_request_status AS ENUM ('new', 'contacted', 'approved', 'rejected');

CREATE TABLE signup_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name  text NOT NULL CHECK (char_length(business_name) BETWEEN 2 AND 120),
  contact_name   text NOT NULL CHECK (char_length(contact_name) BETWEEN 2 AND 120),
  email          text NOT NULL CHECK (char_length(email) <= 200),
  phone          text NOT NULL CHECK (char_length(phone) <= 30),
  city           text NOT NULL CHECK (char_length(city) <= 80),
  state          char(2) NOT NULL,
  segment        text NOT NULL CHECK (char_length(segment) <= 40),
  stores_count   int NOT NULL DEFAULT 1 CHECK (stores_count BETWEEN 1 AND 1000),
  message        text CHECK (char_length(message) <= 1000),
  status         signup_request_status NOT NULL DEFAULT 'new',
  notes          text CHECK (char_length(notes) <= 2000),     -- anotações internas da plataforma
  tenant_id      uuid REFERENCES tenants(id) ON DELETE SET NULL, -- cliente criado na aprovação
  handled_by     uuid REFERENCES platform_admins(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signup_requests_status_idx ON signup_requests (status, created_at DESC);
CREATE TRIGGER signup_requests_updated BEFORE UPDATE ON signup_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------------
-- Marketplace: a loja escolhe aparecer (desligado por padrão)
-- ------------------------------------------------------------------
ALTER TABLE stores ADD COLUMN show_in_marketplace boolean NOT NULL DEFAULT false;

-- Texto normalizado para busca: minúsculo e sem acento ("Açaí" = "acai")
CREATE FUNCTION search_norm(t text) RETURNS text
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = public, pg_temp
  AS $$ SELECT lower(public.unaccent(coalesce(t, ''))) $$;

/*
  Lê ENTRE clientes, por isso roda como dono das tabelas (SECURITY DEFINER) e devolve
  só dados públicos de lojas ativas, de clientes ativos, que ligaram show_in_marketplace.
  A API (app_user, sem BYPASSRLS) só consegue executar estas funções.
*/

-- Cidades com pelo menos uma loja no marketplace
CREATE FUNCTION marketplace_cities()
RETURNS TABLE (city text, state text, stores int)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.city, s.state::text, count(*)::int
  FROM stores s JOIN tenants t ON t.id = s.tenant_id
  WHERE s.show_in_marketplace AND s.is_active AND t.is_active
  GROUP BY s.city, s.state
  ORDER BY count(*) DESC, s.city
$$;

-- Lojas de uma cidade; com p_q, só as que têm o termo no nome da loja/marca ou em algum produto
CREATE FUNCTION marketplace_stores(p_city text, p_state text, p_q text DEFAULT NULL)
RETURNS TABLE (
  store_id uuid, tenant_slug text, store_slug text, store_name text, brand_name text,
  logo_url text, cover_url text, primary_color text,
  neighborhood text, city text, state text, timezone text,
  accepts_delivery boolean, accepts_pickup boolean, accepts_dine_in boolean,
  delivery_time_min int, delivery_time_max int, pickup_time_min int, pickup_time_max int,
  min_order_cents int, is_paused boolean, min_fee_cents int,
  name_match boolean, hours jsonb, special jsonb, products jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH q AS (SELECT nullif(search_norm(trim(p_q)), '') AS term),
  base AS (
    SELECT s.*, t.slug AS t_slug, b.display_name, b.logo_url AS b_logo, b.cover_url AS b_cover, b.primary_color AS b_color
    FROM stores s
    JOIN tenants t ON t.id = s.tenant_id
    JOIN tenant_branding b ON b.tenant_id = s.tenant_id
    WHERE s.show_in_marketplace AND s.is_active AND t.is_active
      AND search_norm(s.city) = search_norm(p_city) AND s.state = upper(p_state)
  ),
  matched AS (
    SELECT p.store_id,
      jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'description', p.description, 'imageUrl', p.image_url,
        'priceCents', coalesce(p.promo_price_cents, p.price_cents), 'fromPrice', c.kind = 'pizza' OR EXISTS (
          SELECT 1 FROM product_option_groups pog WHERE pog.product_id = p.id)
      ) ORDER BY p.name) FILTER (WHERE p.rn <= 4) AS products
    FROM (
      SELECT p.*, row_number() OVER (PARTITION BY p.store_id ORDER BY p.name) AS rn
      FROM products p, q
      WHERE q.term IS NOT NULL AND p.store_id IN (SELECT id FROM base)
        AND p.show_in_catalog AND p.is_available
        AND (search_norm(p.name) LIKE '%' || q.term || '%' OR search_norm(p.description) LIKE '%' || q.term || '%')
    ) p
    JOIN categories c ON c.id = p.category_id AND c.is_active
    GROUP BY p.store_id
  )
  SELECT b.id, b.t_slug, b.slug, b.name, b.display_name,
    b.b_logo, b.b_cover, b.b_color,
    b.neighborhood, b.city, b.state::text, b.timezone,
    b.accepts_delivery, b.accepts_pickup, b.accepts_dine_in,
    b.delivery_time_min, b.delivery_time_max, b.pickup_time_min, b.pickup_time_max,
    b.min_order_cents, b.is_paused,
    (SELECT min(n.fee_cents) FROM delivery_neighborhoods n WHERE n.store_id = b.id AND n.is_active)::int,
    q.term IS NOT NULL AND (search_norm(b.name) LIKE '%' || q.term || '%' OR search_norm(b.display_name) LIKE '%' || q.term || '%'),
    coalesce((SELECT jsonb_agg(jsonb_build_object('weekday', h.weekday, 'opensAt', to_char(h.opens_at, 'HH24:MI'), 'closesAt', to_char(h.closes_at, 'HH24:MI')))
              FROM store_opening_hours h WHERE h.store_id = b.id), '[]'),
    coalesce((SELECT jsonb_agg(jsonb_build_object('date', to_char(x.date, 'YYYY-MM-DD'), 'isClosed', x.is_closed,
                'opensAt', to_char(x.opens_at, 'HH24:MI'), 'closesAt', to_char(x.closes_at, 'HH24:MI')))
              FROM store_special_hours x WHERE x.store_id = b.id AND x.date >= current_date - 1), '[]'),
    coalesce(m.products, '[]')
  FROM base b
  CROSS JOIN q
  LEFT JOIN matched m ON m.store_id = b.id
  WHERE q.term IS NULL
     OR m.products IS NOT NULL
     OR search_norm(b.name) LIKE '%' || q.term || '%'
     OR search_norm(b.display_name) LIKE '%' || q.term || '%'
  ORDER BY b.display_name, b.name
$$;

REVOKE ALL ON FUNCTION marketplace_cities() FROM PUBLIC;
REVOKE ALL ON FUNCTION marketplace_stores(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION marketplace_cities() TO app_user;
GRANT EXECUTE ON FUNCTION marketplace_stores(text, text, text) TO app_user;
GRANT EXECUTE ON FUNCTION search_norm(text) TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_admins, signup_requests TO app_user;
