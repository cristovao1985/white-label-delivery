-- Prospecção: ponto da loja no Google Maps, para já vir preenchido ao criar a loja.
ALTER TABLE prospects
  ADD COLUMN latitude double precision CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN longitude double precision CHECK (longitude BETWEEN -180 AND 180);
