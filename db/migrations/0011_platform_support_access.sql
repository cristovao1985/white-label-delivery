-- Acesso de suporte: o administrador da plataforma entra no painel de um cliente para ajudar.
-- Cada acesso fica registrado (quem, qual cliente, quando, por quê).
CREATE TABLE platform_access_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id    uuid NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  reason      text CHECK (char_length(reason) <= 300),
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_access_log_tenant_idx ON platform_access_log (tenant_id, created_at DESC);
GRANT SELECT, INSERT ON platform_access_log TO app_user;
