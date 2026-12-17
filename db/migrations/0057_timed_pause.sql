-- Pausa com hora para acabar: a loja pausa por 15, 30 ou 60 minutos e volta sozinha.
-- Vazio com a loja pausada = só volta quando alguém retomar.
ALTER TABLE stores ADD COLUMN paused_until timestamptz;

-- roda de tempos em tempos para todas as lojas (por isso SECURITY DEFINER); só encerra pausa vencida
CREATE FUNCTION resume_paused_stores() RETURNS int
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public AS $$
  WITH r AS (
    UPDATE stores SET is_paused = false, paused_until = NULL
     WHERE is_paused AND paused_until <= now()
    RETURNING 1)
  SELECT count(*)::int FROM r
$$;
REVOKE ALL ON FUNCTION resume_paused_stores() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION resume_paused_stores() TO app_user;
