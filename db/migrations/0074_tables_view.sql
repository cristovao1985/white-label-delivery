-- Tela de mesas do painel: quantas mesas a loja tem (0 = não usa mesa numerada) e quantas pessoas há na mesa.
ALTER TABLE stores ADD COLUMN table_count smallint NOT NULL DEFAULT 0 CHECK (table_count BETWEEN 0 AND 300);
ALTER TABLE orders ADD COLUMN people smallint CHECK (people BETWEEN 1 AND 99);
