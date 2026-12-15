-- Comanda de papel lida pela câmera.
--
-- Produto "valor na hora" (ex.: self-service por valor): o preço não vem do cadastro, é informado
-- ao lançar (painel ou comanda). Não aparece no cardápio online nem no totem.
--
-- A loja monta o modelo da comanda (qual produto é o "Self-service R$" e quais itens aparecem com
-- quantidade). Cada alteração aumenta a versão, que vai impressa no código da comanda: assim uma
-- comanda impressa com um modelo antigo não é lida com a lista de itens nova.
--
-- O pedido guarda o número da comanda (para avisar se a mesma comanda for lançada duas vezes no
-- dia) e a foto tirada na leitura, como comprovante.

ALTER TABLE products ADD COLUMN open_price boolean NOT NULL DEFAULT false;

ALTER TABLE stores ADD COLUMN paper_tab jsonb;

ALTER TABLE orders ADD COLUMN paper_tab_number integer;
ALTER TABLE orders ADD COLUMN paper_tab_photo text;
CREATE INDEX orders_paper_tab_idx ON orders (store_id, paper_tab_number, placed_at) WHERE paper_tab_number IS NOT NULL;
