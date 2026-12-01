-- Rota de entrega: de onde veio a localização do endereço do pedido (orders.delivery_location).
--   geocoded    = achada pelo endereço completo
--   approximate = só a rua/bairro (confira no mapa)
--   manual      = definida pela loja (link do Google Maps) ou pelo cliente (GPS)
ALTER TABLE orders
  ADD COLUMN delivery_location_source text
  CHECK (delivery_location_source IN ('geocoded', 'approximate', 'manual'));
