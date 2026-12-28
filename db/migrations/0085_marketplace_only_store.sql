-- Link curto (oxedelivery.com/loja): na vitrine, quais clientes têm uma loja só e dispensam o nome da unidade no endereço.
CREATE FUNCTION marketplace_single_store(p_slugs text[])
RETURNS TABLE (slug text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT t.slug FROM tenants t JOIN stores s ON s.tenant_id = t.id AND s.is_active
  WHERE t.is_active AND t.slug = ANY (p_slugs)
  GROUP BY t.slug HAVING count(*) = 1
$$;
REVOKE ALL ON FUNCTION marketplace_single_store(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION marketplace_single_store(text[]) TO app_user;
