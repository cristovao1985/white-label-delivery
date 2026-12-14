-- Aparelhos do monitor da cozinha (TV, tablet). O aparelho abre /monitor e mostra um código; o dono
-- ou o gerente aprova o código no painel, dando nome, loja e tela. O aparelho recebe um acesso próprio
-- (só o monitor daquela loja), sem login de usuário, e pode ser desconectado a qualquer momento.
-- Tabelas SEM RLS (como as das integrações): o aparelho ainda não tem cliente quando pede o código, e o
-- acesso dele é conferido antes de saber de qual cliente é. A API sempre filtra por tenant e loja.

CREATE TABLE kitchen_devices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id      uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name          text NOT NULL,
  station       text NOT NULL DEFAULT 'kitchen' CHECK (station IN ('all', 'kitchen', 'kitchen2', 'bar')),
  secret_hash   text NOT NULL,              -- sha256 do segredo do aparelho (o segredo fica só no aparelho)
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz,
  revoked_at    timestamptz
);
CREATE INDEX kitchen_devices_store_idx ON kitchen_devices (store_id) WHERE revoked_at IS NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON kitchen_devices TO app_user;

-- Pedido de conexão: código de 6 dígitos que vale poucos minutos. O aparelho consulta com o poll_token
-- (que só ele tem); aprovado, recebe o acesso uma única vez (device_token é apagado ao entregar).
CREATE TABLE kitchen_pairings (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL,
  poll_hash     text NOT NULL,
  expires_at    timestamptz NOT NULL,
  device_id     uuid REFERENCES kitchen_devices(id) ON DELETE CASCADE,
  device_token  text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX kitchen_pairings_code_idx ON kitchen_pairings (code) WHERE device_id IS NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON kitchen_pairings TO app_user;

-- Quem marcou pronto (ou desfez) no monitor: aparelho ou usuário. Base para o tempo de preparo.
CREATE TABLE kitchen_marks (
  id          bigserial PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id    uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  station     text NOT NULL,
  done        boolean NOT NULL,
  device_id   uuid REFERENCES kitchen_devices(id) ON DELETE SET NULL,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kitchen_marks_order_idx ON kitchen_marks (order_id);
ALTER TABLE kitchen_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE kitchen_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON kitchen_marks
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON kitchen_marks TO app_user;
GRANT USAGE ON SEQUENCE kitchen_marks_id_seq TO app_user;
