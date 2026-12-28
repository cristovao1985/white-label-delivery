-- Busca da vitrine: "a partir de" só quando alguma opção do produto é paga (escolher a carne de graça não muda o preço).

CREATE OR REPLACE FUNCTION public.marketplace_stores(p_city text, p_state text, p_q text DEFAULT NULL::text)
 RETURNS TABLE(store_id uuid, tenant_slug text, store_slug text, store_name text, brand_name text, logo_url text, cover_url text, primary_color text, neighborhood text, city text, state text, timezone text, accepts_delivery boolean, accepts_pickup boolean, accepts_dine_in boolean, delivery_time_min integer, delivery_time_max integer, pickup_time_min integer, pickup_time_max integer, min_order_cents integer, is_paused boolean, min_fee_cents integer, name_match boolean, hours jsonb, special jsonb, products jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
          SELECT 1 FROM product_option_groups pog JOIN options o ON o.group_id = pog.group_id
          WHERE pog.product_id = p.id AND o.is_available AND o.price_cents > 0)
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
$function$;
