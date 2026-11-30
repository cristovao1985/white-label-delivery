-- Pedidos lançados pelo gestor no painel.

-- Novos canais de origem
ALTER TYPE order_channel ADD VALUE IF NOT EXISTS 'whatsapp';
ALTER TYPE order_channel ADD VALUE IF NOT EXISTS 'phone';

-- Pedido de marketplace digitado à mão não tem o id interno da plataforma
-- (só o código curto, em external_display_id). Antes, external_id era obrigatório
-- para qualquer canal que não fosse catálogo/balcão.
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_check;

-- Quem lançou o pedido (null = cliente pelo catálogo ou integração)
ALTER TABLE orders ADD COLUMN created_by uuid REFERENCES users(id) ON DELETE SET NULL;
