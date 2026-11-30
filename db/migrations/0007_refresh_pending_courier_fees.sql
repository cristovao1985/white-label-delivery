-- Corrige entregas pendentes (não pagas) que ficaram com o valor calculado pela regra antiga
-- do entregador: passam a seguir a regra atual. Entregas já pagas não mudam.
UPDATE delivery_orders dor
   SET courier_fee_cents = CASE c.pay_type
         WHEN 'fixed_per_delivery' THEN c.pay_value
         WHEN 'percent_of_fee'     THEN round(o.delivery_fee_cents * c.pay_value / 10000.0)::int
         ELSE 0
       END
  FROM deliveries d
  JOIN couriers c ON c.id = d.courier_id
  JOIN orders o ON true
 WHERE d.id = dor.delivery_id AND o.id = dor.order_id AND dor.payment_id IS NULL;

UPDATE deliveries d
   SET courier_fee_cents = COALESCE((SELECT sum(courier_fee_cents) FROM delivery_orders x WHERE x.delivery_id = d.id), 0);
