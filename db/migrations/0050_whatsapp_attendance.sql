-- Atendimento no WhatsApp (extensão): robô ligado ou não por loja, e quem está fora dele.
-- Conversa sem linha aqui = robô liberado. Das conversas só ficam nome e número, nunca as mensagens.

CREATE TABLE whatsapp_settings (
  store_id       uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  robot_enabled  boolean NOT NULL DEFAULT false,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE whatsapp_chats (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id    uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  phone       text,          -- sem o 55 e sem o 9; vazio quando o WhatsApp só mostra o nome
  name        text,
  state       text NOT NULL CHECK (state IN ('waiting', 'paused', 'off')), -- pediu atendente | com a equipe | nunca usar o robô
  until       timestamptz,   -- volta ao robô sozinha; vazio = só quando alguém devolver
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (phone IS NOT NULL OR name IS NOT NULL)
);
CREATE UNIQUE INDEX whatsapp_chats_phone_idx ON whatsapp_chats (store_id, phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX whatsapp_chats_name_idx ON whatsapp_chats (store_id, lower(name)) WHERE phone IS NULL;

ALTER TABLE whatsapp_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON whatsapp_settings
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY store_scope ON whatsapp_settings AS RESTRICTIVE
  USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id));

ALTER TABLE whatsapp_chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE whatsapp_chats FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON whatsapp_chats
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY store_scope ON whatsapp_chats AS RESTRICTIVE
  USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON whatsapp_settings, whatsapp_chats TO app_user;
