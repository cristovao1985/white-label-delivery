-- Como cada loja recebe o pedido:
--   auto_prepare_catalog: pedido do cardápio/app vai direto para "Em preparo" (sem o atendente aceitar).
--                         Pedido agendado continua esperando o aceite.
--   auto_prepare_manual:  pedido lançado no painel já sai marcado "Enviar direto para preparo".
ALTER TABLE stores
  ADD COLUMN auto_prepare_catalog boolean NOT NULL DEFAULT false,
  ADD COLUMN auto_prepare_manual boolean NOT NULL DEFAULT true;
