-- Preço promocional de um sabor em um tamanho (categorias "Tamanhos e sabores").
-- Vazio = sem promoção. Quando há, é o preço cobrado; o normal aparece riscado no catálogo.
ALTER TABLE product_size_prices
  ADD COLUMN promo_price_cents int CHECK (promo_price_cents >= 0 AND promo_price_cents < price_cents);
