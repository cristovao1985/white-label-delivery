-- Dias da semana em que o produto é vendido (0 = domingo … 6 = sábado). NULL = todos os dias.
ALTER TABLE products
  ADD COLUMN sale_days smallint[] CHECK (
    sale_days IS NULL
    OR (cardinality(sale_days) BETWEEN 1 AND 6 AND sale_days <@ ARRAY[0, 1, 2, 3, 4, 5, 6]::smallint[])
  );
