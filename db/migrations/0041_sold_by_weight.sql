-- Produto fracionado: vendido a cada 100 g. O preço do produto é o de 100 g e a quantidade conta
-- porções de 100 g (quantidade 3 = 300 g), então pedido, caixa e relatórios continuam em números
-- inteiros. Complementos de um produto fracionado são cobrados uma vez por item, não a cada 100 g.
--
-- O item do pedido guarda a marcação (como o nome e o preço), para o histórico não mudar se o
-- produto for alterado depois.

ALTER TABLE products ADD COLUMN sold_by_weight boolean NOT NULL DEFAULT false;
ALTER TABLE order_items ADD COLUMN sold_by_weight boolean NOT NULL DEFAULT false;
