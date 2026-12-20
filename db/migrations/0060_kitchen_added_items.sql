-- Item somado num pedido aberto (comanda): só o que é novo volta para a cozinha ou o balcão.
-- kitchen_done_qty: quanto deste item já tinha sido preparado quando o pedido foi alterado.
ALTER TABLE order_items ADD COLUMN kitchen_done_qty integer NOT NULL DEFAULT 0 CHECK (kitchen_done_qty >= 0);
-- desde quando os itens somados esperam (o relógio do monitor não conta desde o primeiro pedido da mesa)
ALTER TABLE orders ADD COLUMN kitchen_since timestamptz;
