-- Numeração dos pedidos: contínua (#1, #2… sem parar) ou recomeçando todo dia (#1 no primeiro pedido do dia).
-- O "dia" vira às 5h da manhã no fuso da loja: o pedido da madrugada conta no expediente que começou na noite anterior.
ALTER TABLE stores ADD COLUMN daily_order_numbers boolean NOT NULL DEFAULT false;

-- dia do último número entregue (só com a numeração diária; vazio na contínua)
ALTER TABLE store_order_counters ADD COLUMN business_date date;

-- com a numeração diária o mesmo número volta a aparecer em outros dias
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_store_id_number_key;
CREATE INDEX IF NOT EXISTS orders_store_number_idx ON orders (store_id, number);

CREATE OR REPLACE FUNCTION next_order_number(p_store_id uuid) RETURNS int LANGUAGE sql AS $$
  INSERT INTO store_order_counters AS c (store_id, last_number, business_date)
  SELECT s.id, 1,
         CASE WHEN s.daily_order_numbers THEN ((now() AT TIME ZONE s.timezone) - interval '5 hours')::date END
  FROM stores s
  WHERE s.id = p_store_id
  ON CONFLICT (store_id) DO UPDATE SET
    last_number = CASE
      WHEN EXCLUDED.business_date IS NULL OR EXCLUDED.business_date = c.business_date THEN c.last_number + 1
      ELSE 1
    END,
    business_date = EXCLUDED.business_date
  RETURNING last_number;
$$;
