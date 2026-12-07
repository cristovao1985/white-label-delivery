-- Origem do pedido: Instagram e Facebook (pedido recebido no Direct ou no Messenger e lançado no painel)
ALTER TYPE order_channel ADD VALUE IF NOT EXISTS 'instagram';
ALTER TYPE order_channel ADD VALUE IF NOT EXISTS 'facebook';

-- De qual link o cliente veio ao fazer o pedido pelo catálogo (?origem=instagram na bio, no post, no QR do panfleto…).
-- Vazio = link sem marcação.
ALTER TABLE orders ADD COLUMN source text CHECK (source ~ '^[a-z0-9_-]{1,30}$');
