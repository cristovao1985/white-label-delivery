-- Monitor da cozinha, totem e comanda de papel são liberados pelo administrador da plataforma, loja
-- por loja, na mesma tabela das integrações. Sem a liberação, o menu some do painel da loja, as telas
-- conectadas param de abrir e o servidor recusa as chamadas desses recursos.

ALTER TABLE store_integration_access ADD COLUMN kds boolean NOT NULL DEFAULT false;
ALTER TABLE store_integration_access ADD COLUMN totem boolean NOT NULL DEFAULT false;
ALTER TABLE store_integration_access ADD COLUMN paper_tab boolean NOT NULL DEFAULT false;
