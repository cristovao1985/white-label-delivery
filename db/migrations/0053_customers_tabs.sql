-- Gestão de clientes e conta de fiado.
--   customers: funcionário e entregador também têm cadastro (o telefone deixa de ser obrigatório).
--   tab_payments: cada recebimento de fiado (pode ser parcial), ligado ao caixa do dia do pagamento.
--   tab_payment_orders: quanto do recebimento quitou cada pedido (do mais antigo para o mais novo).

-- mesma regra da API (common/phone.ts, phoneKey): sem o 55 e sem o 9 da frente
CREATE FUNCTION phone_key(raw text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN length(local) = 11 AND substr(local, 3, 1) = '9' THEN left(local, 2) || substr(local, 4)
    WHEN length(local) >= 10 THEN local
  END
  FROM (SELECT CASE WHEN length(d) > 11 AND d LIKE '55%' THEN substr(d, 3) ELSE d END AS local
          FROM (SELECT regexp_replace(coalesce(raw, ''), '\D', '', 'g') AS d) x) y
$$;

ALTER TABLE customers
  ALTER COLUMN phone DROP NOT NULL,
  ADD COLUMN kind text NOT NULL DEFAULT 'customer' CHECK (kind IN ('customer', 'employee', 'courier')),
  ADD COLUMN courier_id uuid REFERENCES couriers(id) ON DELETE SET NULL,
  ADD COLUMN notes text CHECK (char_length(notes) <= 500),
  ADD COLUMN tab_limit_cents int CHECK (tab_limit_cents >= 0),  -- vazio = sem limite; 0 = não vende fiado
  ADD COLUMN edited_at timestamptz;                             -- cadastro feito ou corrigido no painel: o pedido não troca mais o nome
CREATE UNIQUE INDEX customers_courier_idx ON customers (courier_id) WHERE courier_id IS NOT NULL;
CREATE INDEX customers_phone_key_idx ON customers (tenant_id, phone_key(phone));
CREATE INDEX orders_customer_idx ON orders (customer_id, placed_at DESC) WHERE customer_id IS NOT NULL;

CREATE TABLE tab_payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL,
  store_id            uuid NOT NULL,
  customer_id         uuid NOT NULL,
  amount_cents        int  NOT NULL CHECK (amount_cents > 0),
  method              text NOT NULL CHECK (method IN ('cash', 'pix', 'credit_card', 'debit_card', 'payroll', 'courier', 'other')),
  register_id         uuid REFERENCES cash_registers(id) ON DELETE SET NULL,   -- caixa do dia do pagamento
  movement_id         uuid REFERENCES cash_movements(id) ON DELETE SET NULL,   -- em dinheiro: o reforço lançado na gaveta
  courier_payment_id  uuid REFERENCES courier_payments(id) ON DELETE CASCADE,  -- descontado no acerto do entregador
  notes               text CHECK (char_length(notes) <= 200),
  created_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, store_id) REFERENCES stores(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON tab_payments (store_id, created_at DESC);
CREATE INDEX ON tab_payments (customer_id, created_at DESC);
CREATE INDEX ON tab_payments (register_id);
CREATE INDEX ON tab_payments (courier_payment_id) WHERE courier_payment_id IS NOT NULL;

CREATE TABLE tab_payment_orders (
  payment_id    uuid NOT NULL REFERENCES tab_payments(id) ON DELETE CASCADE,
  tenant_id     uuid NOT NULL,
  store_id      uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  order_id      uuid NOT NULL,
  amount_cents  int  NOT NULL CHECK (amount_cents > 0),
  PRIMARY KEY (payment_id, order_id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON tab_payment_orders (order_id);

ALTER TABLE courier_payments ADD COLUMN tab_discount_cents int NOT NULL DEFAULT 0 CHECK (tab_discount_cents >= 0);
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_tab_settled_with_check;
ALTER TABLE orders ADD CONSTRAINT orders_tab_settled_with_check
  CHECK (tab_settled_with IN ('cash', 'pix', 'credit_card', 'debit_card', 'payroll', 'courier', 'other'));

-- ------------------------------------------------------------- dados que já existem
-- fiado só com o nome: cada nome vira um cadastro
INSERT INTO customers (tenant_id, name)
SELECT tenant_id, (array_agg(trim(customer_name) ORDER BY placed_at DESC))[1]
  FROM orders WHERE payment_method = 'tab' AND customer_id IS NULL AND trim(customer_name) <> ''
 GROUP BY tenant_id, search_norm(trim(customer_name));
UPDATE orders o SET customer_id = c.id
  FROM customers c
 WHERE o.payment_method = 'tab' AND o.customer_id IS NULL AND c.tenant_id = o.tenant_id AND c.phone IS NULL
   AND search_norm(c.name) = search_norm(trim(o.customer_name));

-- cliente com o telefone de um entregador é o próprio entregador
UPDATE customers c SET courier_id = x.courier_id, kind = 'courier'
  FROM (SELECT DISTINCT ON (k.id) k.id AS courier_id, cu.id AS customer_id
          FROM couriers k JOIN customers cu ON cu.tenant_id = k.tenant_id AND phone_key(cu.phone) = phone_key(k.phone)
         ORDER BY k.id, cu.created_at) x
 WHERE c.id = x.customer_id
   AND NOT EXISTS (SELECT 1 FROM couriers k2 WHERE k2.tenant_id = c.tenant_id AND phone_key(k2.phone) = phone_key(c.phone) AND k2.id < x.courier_id);

-- baixas antigas viram recebimentos (no caixa que estava aberto na hora)
INSERT INTO tab_payments (tenant_id, store_id, customer_id, amount_cents, method, register_id, movement_id, created_by, created_at)
SELECT o.tenant_id, o.store_id, o.customer_id, sum(o.total_cents), coalesce(o.tab_settled_with, 'other'),
       (SELECT r.id FROM cash_registers r WHERE r.store_id = o.store_id AND r.opened_at <= o.tab_settled_at AND coalesce(r.closed_at, 'infinity') >= o.tab_settled_at LIMIT 1),
       CASE WHEN o.tab_settled_with = 'cash' THEN
         (SELECT m.id FROM cash_movements m WHERE m.store_id = o.store_id AND m.category = 'tab' AND m.created_at = o.tab_settled_at LIMIT 1) END,
       (array_agg(o.tab_settled_by))[1], o.tab_settled_at
  FROM orders o
 WHERE o.payment_method = 'tab' AND o.is_paid AND o.tab_settled_at IS NOT NULL AND o.customer_id IS NOT NULL AND o.status <> 'cancelled' AND o.total_cents > 0
 GROUP BY o.tenant_id, o.store_id, o.customer_id, o.tab_settled_at, o.tab_settled_with;
INSERT INTO tab_payment_orders (payment_id, tenant_id, store_id, order_id, amount_cents)
SELECT p.id, o.tenant_id, o.store_id, o.id, o.total_cents
  FROM orders o JOIN tab_payments p ON p.store_id = o.store_id AND p.customer_id = o.customer_id AND p.created_at = o.tab_settled_at AND p.method = coalesce(o.tab_settled_with, 'other')
 WHERE o.payment_method = 'tab' AND o.is_paid AND o.status <> 'cancelled' AND o.total_cents > 0;

-- ------------------------------------------------------------- acesso
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tab_payments', 'tab_payment_orders'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id))', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION phone_key(text) TO app_user;
