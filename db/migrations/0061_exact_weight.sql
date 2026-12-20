-- Peso exato no balcão: 347 g = 3,47 porções de 100 g. Só o produto por peso aceita fração;
-- no aplicativo, no totem e no robô a quantidade continua inteira (a API confere).
ALTER TABLE order_items
  ALTER COLUMN quantity TYPE double precision,
  ALTER COLUMN kitchen_done_qty TYPE double precision,
  ADD CONSTRAINT order_items_whole_units CHECK (sold_by_weight OR quantity = floor(quantity));
