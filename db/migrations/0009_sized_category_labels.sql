-- Categoria "com tamanhos e sabores" serve para pizza, açaí, sorvete, bebidas, porções…
-- (o valor interno do tipo continua 'pizza' para não quebrar dados existentes).

-- Nome do item montado: "Pizza", "Açaí", "Sorvete" → "Açaí 500 ml", "Monte seu açaí".
-- Vazio: usa "Pizza" se a categoria tiver "pizza" no nome, senão o nome da categoria.
ALTER TABLE categories ADD COLUMN item_label text CHECK (char_length(item_label) <= 40);

-- Como chamar as escolhas da tabela: Sabor (pizza, açaí), Produto (bebidas), Opção.
ALTER TABLE categories ADD COLUMN choice_label text NOT NULL DEFAULT 'Sabor'
  CHECK (choice_label IN ('Sabor', 'Produto', 'Opção'));
