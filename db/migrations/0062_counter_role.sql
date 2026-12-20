-- Perfil Balcão: lança pedidos e soma itens na comanda; não recebe, não dá desconto e não cancela.
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'counter';
