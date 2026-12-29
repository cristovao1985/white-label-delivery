-- Bairros onde o cliente disse que entrega (formulário "Quero usar"): entram desativados na primeira loja dele.
ALTER TABLE signup_requests
  ADD COLUMN neighborhoods text[] CHECK (neighborhoods IS NULL OR cardinality(neighborhoods) BETWEEN 1 AND 200);

-- Bairros que as lojas da plataforma já atendem numa cidade. Lê ENTRE clientes: devolve só os nomes, nunca taxa nem loja.
CREATE FUNCTION city_neighborhoods(p_city text, p_state text)
RETURNS TABLE (name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT btrim(n.name)
  FROM delivery_neighborhoods n
  JOIN stores s ON s.id = n.store_id AND s.is_active
  JOIN tenants t ON t.id = s.tenant_id AND t.is_active
  WHERE n.is_active
    AND search_norm(btrim(n.city)) = search_norm(btrim(p_city))
    AND upper(s.state::text) = upper(p_state)
  LIMIT 500
$$;
REVOKE ALL ON FUNCTION city_neighborhoods(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION city_neighborhoods(text, text) TO app_user;
