-- Fotos do cardápio como arquivos: a página leva só o endereço, e o navegador busca (e guarda) cada foto à parte.

-- foto guardada em base64 vira 'data:<md5>' (identifica a versão sem trazer a imagem); link https fica como está
CREATE FUNCTION image_ref(v text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
AS $$ SELECT CASE WHEN v LIKE 'data:%' THEN 'data:' || md5(v) ELSE v END $$;

-- a imagem em si, de qualquer cliente ativo: só o que o cardápio público já mostra
CREATE FUNCTION public_photo(p_kind text, p_key text)
RETURNS TABLE (image text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_kind = 'produto' THEN
    RETURN QUERY SELECT p.image_url FROM products p JOIN tenants t ON t.id = p.tenant_id AND t.is_active WHERE p.id = p_key::uuid AND p.show_in_catalog;
  ELSIF p_kind = 'categoria' THEN
    RETURN QUERY SELECT c.image_url FROM categories c JOIN tenants t ON t.id = c.tenant_id AND t.is_active WHERE c.id = p_key::uuid AND c.is_active;
  ELSIF p_kind = 'logo' THEN
    RETURN QUERY SELECT b.logo_url FROM tenant_branding b JOIN tenants t ON t.id = b.tenant_id AND t.is_active WHERE t.slug = p_key;
  ELSIF p_kind = 'capa' THEN
    RETURN QUERY SELECT b.cover_url FROM tenant_branding b JOIN tenants t ON t.id = b.tenant_id AND t.is_active WHERE t.slug = p_key;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public_photo(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public_photo(text, text) TO app_user;
GRANT EXECUTE ON FUNCTION image_ref(text) TO app_user;
