-- Localização enviada pelo próprio cliente no catálogo ("Estou no endereço de entrega", GPS do celular).
-- É a mais precisa: a rota e o QR do entregador usam este ponto sem precisar localizar o endereço.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_delivery_location_source_check;
ALTER TABLE orders
  ADD CONSTRAINT orders_delivery_location_source_check
  CHECK (delivery_location_source IN ('geocoded', 'approximate', 'manual', 'gps'));
