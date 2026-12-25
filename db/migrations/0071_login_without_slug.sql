-- Login do lojista só com e-mail ou WhatsApp: acha em quais negócios esse acesso existe.
-- Roda como dono das tabelas porque atravessa os clientes (RLS). A senha continua conferida na API.
CREATE INDEX users_email_idx ON users (email) WHERE email IS NOT NULL;
CREATE INDEX users_phone_idx ON users (phone) WHERE phone IS NOT NULL;

CREATE FUNCTION find_logins(p_email text, p_phones text[])
RETURNS TABLE (tenant_id uuid, user_id uuid, tenant_slug text, tenant_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, u.id, t.slug, t.name
  FROM users u JOIN tenants t ON t.id = u.tenant_id
  WHERE u.is_active AND t.is_active AND (u.email = p_email::citext OR u.phone = ANY (p_phones))
  ORDER BY t.created_at
  LIMIT 20
$$;
REVOKE ALL ON FUNCTION find_logins(text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION find_logins(text, text[]) TO app_user;
