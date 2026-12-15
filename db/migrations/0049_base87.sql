-- Base87: atendente de IA no WhatsApp que monta pedidos da loja.
-- São duas chaves, uma para cada direção:
--   Oxe -> Base87: o token que a Base87 gera (guardado criptografado, porque funciona como senha);
--   Base87 -> Oxe: a chave que a Oxe cria ao conectar (aqui só o hash; o texto vai uma única vez para a Base87).
-- Liberada pelo administrador da plataforma, loja por loja, como as outras integrações.

ALTER TABLE store_integration_access ADD COLUMN base87 boolean NOT NULL DEFAULT false;

-- Sem RLS (como as outras integrações): a chave é conferida antes de saber de qual cliente ela é.
CREATE TABLE base87_connections (
  store_id       uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  token_enc      text NOT NULL,          -- AES-256-GCM
  key_hash       text UNIQUE,            -- sha256; vazio = token guardado, mas ainda não conectada
  company        text,                   -- nome do cliente na Base87, para a loja conferir
  connection_id  text,
  connected_at   timestamptz,
  last_used_at   timestamptz,            -- última vez que a Base87 chamou a Oxe
  last_error     text,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX base87_connections_tenant_idx ON base87_connections (tenant_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON base87_connections TO app_user;

-- Pedidos da Oxe ligados à Base87: a chave que impede o pedido repetido e o pedido de cancelamento do cliente.
-- A linha também nasce quando o cliente pede pelo WhatsApp para cancelar um pedido feito por outro canal.
CREATE TABLE base87_orders (
  order_id             uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  tenant_id            uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  store_id             uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  idempotency_key      text,
  cancel_requested_at  timestamptz,
  cancel_reason        text,
  cancel_answer        text CHECK (cancel_answer IN ('accepted', 'refused')),
  cancel_answered_at   timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, idempotency_key)
);
ALTER TABLE base87_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE base87_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON base87_orders
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY store_scope ON base87_orders AS RESTRICTIVE
  USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON base87_orders TO app_user;
