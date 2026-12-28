-- Prospecção (super admin): lojas achadas no Google Maps, ou cadastradas à mão, para oferecer a plataforma.
CREATE TABLE prospects (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id          text UNIQUE,               -- identificação no Google Maps; vazio = cadastrada à mão
  name              text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  category          text CHECK (char_length(category) <= 100),
  city              text NOT NULL CHECK (char_length(city) <= 80),
  state             char(2) NOT NULL,
  address           text CHECK (char_length(address) <= 300),
  phone             text CHECK (char_length(phone) <= 40),
  phone_norm        text,                      -- 55 + DDD + número, para comparar
  website           text CHECK (char_length(website) <= 1000),
  instagram         text CHECK (char_length(instagram) <= 60),
  terms             text[] NOT NULL DEFAULT '{}',  -- buscas que trouxeram a loja ("pizzaria", "açaí"), para separar a lista
  rating            real,
  reviews           int NOT NULL DEFAULT 0,
  status            text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'interested', 'client', 'discarded')),
  notes             text CHECK (char_length(notes) <= 2000),
  last_contact_at   timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX prospects_city_idx ON prospects (state, city);
CREATE INDEX prospects_phone_idx ON prospects (phone_norm);
CREATE TRIGGER prospects_updated BEFORE UPDATE ON prospects FOR EACH ROW EXECUTE FUNCTION set_updated_at();

GRANT SELECT, INSERT, UPDATE, DELETE ON prospects TO app_user;

-- Lojas que já estão na plataforma, para não oferecer a quem já tem.
CREATE FUNCTION platform_store_contacts()
RETURNS TABLE (store_name text, tenant_name text, brand_name text, phone text, city text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.name::text, t.name::text, b.display_name::text, s.phone::text, s.city::text, s.state::text
  FROM stores s
  JOIN tenants t ON t.id = s.tenant_id
  LEFT JOIN tenant_branding b ON b.tenant_id = t.id
  WHERE s.is_active AND t.is_active
$$;
REVOKE ALL ON FUNCTION platform_store_contacts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_store_contacts() TO app_user;
