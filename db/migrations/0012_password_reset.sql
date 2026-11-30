-- "Esqueci minha senha": link por e-mail, válido por 1 hora e de uso único.
-- Só o hash (SHA-256) do token fica no banco; o token em si vai apenas no e-mail.
-- Sem RLS: a redefinição chega só com o token (sem saber o cliente); a API nunca expõe esta tabela.
CREATE TABLE password_reset_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens (user_id, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON password_reset_tokens TO app_user;
