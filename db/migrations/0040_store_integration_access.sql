-- Integrações são contratadas à parte: o administrador da plataforma libera cada app (iFood, Quero)
-- loja por loja. Sem a liberação, a loja não liga a integração, não traz o cardápio e os pedidos
-- novos daquele app deixam de entrar.
--
-- Sem RLS, como as tabelas das integrações: os leitores de pedidos rodam no servidor, para todas as
-- lojas. O painel da loja só lê a linha da própria loja (conferida pelo serviço).

CREATE TABLE store_integration_access (
  store_id    uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ifood       boolean NOT NULL DEFAULT false,
  quero       boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_integration_access_tenant_idx ON store_integration_access (tenant_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON store_integration_access TO app_user;

-- quem já tem uma integração cadastrada continua liberado
INSERT INTO store_integration_access (store_id, tenant_id, ifood, quero)
SELECT store_id, tenant_id, bool_or(app = 'ifood'), bool_or(app = 'quero')
FROM (
  SELECT store_id, tenant_id, 'ifood' AS app FROM ifood_integrations
  UNION ALL
  SELECT store_id, tenant_id, 'quero' FROM quero_integrations
) s
GROUP BY store_id, tenant_id;
