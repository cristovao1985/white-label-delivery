-- Verificação em duas etapas do super admin (Google Authenticator e parecidos).
-- Perdeu o celular e os códigos de recuperação? platform:admin -- --email ... --reset-2fa
CREATE TABLE platform_admin_otp (
  admin_id        uuid PRIMARY KEY REFERENCES platform_admins(id) ON DELETE CASCADE,
  secret          text NOT NULL,                       -- cifrado (common/secret-box.ts)
  enabled_at      timestamptz,                         -- null: QR code mostrado, falta o primeiro código
  last_step       bigint NOT NULL DEFAULT 0,           -- um código não vale duas vezes
  recovery_codes  text[] NOT NULL DEFAULT '{}',        -- só o resumo (sha256) dos que ainda valem
  failures        int NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON platform_admin_otp TO app_user;
