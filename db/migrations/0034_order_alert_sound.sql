-- Som de pedido novo, por loja.
--   alert_sound:  qual som toca (chime = o "plim-plim" de antes)
--   alert_repeat: repete o som enquanto houver pedido em Novos (até ir para preparo)
ALTER TABLE stores
  ADD COLUMN alert_sound text NOT NULL DEFAULT 'chime' CHECK (alert_sound IN ('chime', 'bell', 'phone', 'alarm', 'horn', 'hotel')),
  ADD COLUMN alert_repeat boolean NOT NULL DEFAULT false;
