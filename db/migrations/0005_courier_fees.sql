-- Gestão de entregas: valor do entregador por pedido, gravado na hora do despacho.
-- Assim o acerto do dia não muda se a regra de pagamento do entregador mudar depois.
ALTER TABLE delivery_orders ADD COLUMN courier_fee_cents int NOT NULL DEFAULT 0 CHECK (courier_fee_cents >= 0);

-- Rotas em aberto por loja (tela "Agora") e histórico por entregador (acerto)
CREATE INDEX IF NOT EXISTS deliveries_open_idx ON deliveries (store_id, courier_id) WHERE status IN ('assigned', 'on_route');
CREATE INDEX IF NOT EXISTS delivery_orders_delivered_idx ON delivery_orders (delivery_id, delivered_at);
