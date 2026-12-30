-- Lojas indicadas pelos clientes (site: página "Indicar uma loja"): entram na Prospecção com quantas vezes foram pedidas.
ALTER TABLE prospects
  ADD COLUMN suggestions int NOT NULL DEFAULT 0 CHECK (suggestions >= 0),
  ADD COLUMN suggested_at timestamptz;   -- última indicação
CREATE INDEX prospects_suggested_idx ON prospects (suggested_at) WHERE suggested_at IS NOT NULL;
