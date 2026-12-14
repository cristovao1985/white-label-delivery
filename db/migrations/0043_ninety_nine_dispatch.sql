-- 99Food: entrega feita pela loja. Quando o pedido sai para entrega, a 99 é avisada com o nome e o
-- telefone do entregador (o cliente acompanha no app da 99). Marca quando esse aviso foi feito.
ALTER TABLE ninety_nine_orders ADD COLUMN dispatched_at timestamptz;
