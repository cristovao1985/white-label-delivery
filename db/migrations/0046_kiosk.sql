-- Totem de autoatendimento: a mesma conexão por código das TVs da cozinha (kitchen_devices), com o
-- tipo da tela. O totem mostra o cardápio da loja e cria o pedido pelo fluxo normal, com a origem
-- "totem" e o pagamento no caixa (a receber).

ALTER TABLE kitchen_devices ADD COLUMN kind text NOT NULL DEFAULT 'kitchen' CHECK (kind IN ('kitchen', 'totem'));

ALTER TYPE order_channel ADD VALUE IF NOT EXISTS 'totem';
