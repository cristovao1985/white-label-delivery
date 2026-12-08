-- App do entregador: uma conta só do motoboy (WhatsApp + PIN) que junta todos os negócios para quem ele entrega.
--
-- courier_accounts e courier_links ficam SEM RLS: são do entregador, cruzam negócios e a API só as lê
-- filtrando pela conta logada (app) ou pelo negócio do usuário (painel). Nunca são listadas por inteiro.

CREATE TABLE courier_accounts (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone                 text NOT NULL UNIQUE CHECK (phone ~ '^55[0-9]{10,11}$'), -- só dígitos, com o 55
  name                  text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  pin_hash              text NOT NULL,
  -- "esqueci o PIN": código de uso único gerado pela loja (só o hash), válido por pouco tempo
  pin_reset_hash        text,
  pin_reset_expires_at  timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  last_login_at         timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON courier_accounts TO app_user;

-- Código fixo do negócio para o entregador entrar (QR ou 6 letras; sem 0/O, 1/I/L). A loja pode gerar outro.
ALTER TABLE tenants ADD COLUMN courier_code text UNIQUE CHECK (courier_code ~ '^[A-HJKMNP-Z2-9]{6}$');

-- Vínculo conta <-> negócio.
--   pending:  pediu para entrar com o código, aguarda a loja aprovar
--   active:   aprovado, ligado a um cadastro em Entregadores (courier_id)
--   revoked:  a loja encerrou o acesso; o entregador continua vendo o histórico e o saldo a receber
--   rejected: a loja recusou
CREATE TABLE courier_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES courier_accounts(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  courier_id  uuid REFERENCES couriers(id) ON DELETE SET NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'revoked', 'rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  decided_at  timestamptz,
  decided_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (account_id, tenant_id),
  CHECK (status NOT IN ('active', 'revoked') OR courier_id IS NOT NULL)
);
-- um cadastro de entregador pertence a uma conta só
CREATE UNIQUE INDEX courier_links_courier_uq ON courier_links (courier_id) WHERE courier_id IS NOT NULL;
CREATE INDEX courier_links_tenant_idx ON courier_links (tenant_id, status);
GRANT SELECT, INSERT, UPDATE, DELETE ON courier_links TO app_user;
