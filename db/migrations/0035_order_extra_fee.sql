-- Taxa extra em valor (R$) no pedido lançado pelo painel, ex.: cobrir a taxa de outra plataforma.
-- Opcional (0 = sem taxa) e soma no total do pedido.
ALTER TABLE orders
  ADD COLUMN extra_fee_cents integer NOT NULL DEFAULT 0 CHECK (extra_fee_cents >= 0);
