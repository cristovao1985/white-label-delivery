-- Monitor da cozinha (KDS). Cada categoria do cardápio diz em qual tela da cozinha os itens aparecem
-- (none = não passa pela cozinha, ex.: refrigerante em lata). Cada tela marca a sua parte do pedido
-- como pronta em kitchen_done ({ "kitchen": "2026-12-14T15:00:00Z", "bar": … }); quando todas as
-- telas do pedido terminam, kitchen_ready_at guarda a hora. A alteração no pedido já avisa os
-- quadros abertos (gatilho orders_notify).
ALTER TABLE categories
  ADD COLUMN kitchen_station text NOT NULL DEFAULT 'kitchen'
  CHECK (kitchen_station IN ('kitchen', 'kitchen2', 'bar', 'none'));

ALTER TABLE orders
  ADD COLUMN kitchen_done jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN kitchen_ready_at timestamptz;
