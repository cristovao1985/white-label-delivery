-- Quem lançou cada item (no balcão, várias pessoas somam itens na mesma comanda).
-- Lista de partes: [{"userId", "name", "quantity", "at"}]. Vazia: pedido do cliente (app, totem) ou anterior a este registro.
ALTER TABLE order_items ADD COLUMN launched_by jsonb NOT NULL DEFAULT '[]';
-- comissão de quem lança, sobre o que cada pessoa vendeu; NULL = a loja não paga
ALTER TABLE stores ADD COLUMN staff_commission_percent numeric(4,2) CHECK (staff_commission_percent > 0 AND staff_commission_percent <= 50);
