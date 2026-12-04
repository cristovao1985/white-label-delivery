-- Selo no card do produto no catálogo ("Promoção", "Mais vendido", "Novo" ou um texto curto da loja).
ALTER TABLE products ADD COLUMN badge text CHECK (char_length(badge) BETWEEN 1 AND 20);
