-- Programa de pontos da marca: o cliente junta pontos a cada R$ 1 em produtos e troca por prêmios.
-- É no lugar do cartão de selos (loyalty_programs): a marca usa um ou outro.
CREATE TABLE points_programs (
  tenant_id           uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  is_active           boolean NOT NULL DEFAULT true,
  points_per_real     int NOT NULL DEFAULT 1 CHECK (points_per_real BETWEEN 1 AND 100),
  -- bônus no primeiro pedido concluído do cliente
  welcome_points      int NOT NULL DEFAULT 0 CHECK (welcome_points BETWEEN 0 AND 100000),
  -- os pontos vencem depois de tantos dias sem juntar nenhum (vazio = não vencem)
  valid_days          int CHECK (valid_days BETWEEN 7 AND 1095),
  -- conta também o pedido lançado pela loja (balcão, telefone, WhatsApp); cardápio e totem contam sempre
  count_store_orders  boolean NOT NULL DEFAULT true,
  -- só contam os pedidos feitos depois que o programa foi ligado
  starts_at           timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER points_programs_updated BEFORE UPDATE ON points_programs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE points_rewards (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('discount', 'product', 'free_delivery')),
  points          int  NOT NULL CHECK (points BETWEEN 1 AND 1000000),
  -- desconto: o valor; frete grátis: até quanto a loja cobre (vazio = a taxa toda)
  discount_cents  int CHECK (discount_cents > 0),
  product_id      uuid,
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES products(tenant_id, id) ON DELETE CASCADE,
  CHECK (kind <> 'discount' OR discount_cents IS NOT NULL),
  CHECK ((kind = 'product') = (product_id IS NOT NULL))
);

-- pedido que usou pontos: o valor está em discount_cents; o nome do prêmio fica mesmo que ele seja apagado
ALTER TABLE orders ADD COLUMN points_used int NOT NULL DEFAULT 0 CHECK (points_used >= 0);
ALTER TABLE orders ADD COLUMN points_reward text CHECK (char_length(points_reward) <= 200);
ALTER TABLE orders ADD COLUMN points_reward_kind text;

-- extrato: o saldo é a soma
CREATE TABLE points_entries (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id  uuid NOT NULL,
  order_id     uuid,
  kind         text NOT NULL CHECK (kind IN ('earn', 'welcome', 'redeem', 'adjust', 'expire')),
  points       int  NOT NULL CHECK (points <> 0),
  -- pontos por real da época (correção de valor no pedido antigo usa a mesma regra)
  rate         int,
  reason       text CHECK (char_length(reason) <= 200),
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, kind),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON points_entries (customer_id, created_at DESC);
CREATE INDEX ON points_entries (tenant_id, created_at DESC);

-- os pontos são da marca (todas as lojas), como o cadastro do cliente: sem recorte por loja
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['points_programs', 'points_rewards', 'points_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
      USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_user', t);
  END LOOP;
END $$;

-- Saldo do cliente. Vencido (sem juntar pontos há mais de valid_days) = zero.
CREATE FUNCTION points_balance(customer uuid) RETURNS int LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p.valid_days IS NOT NULL AND max(e.created_at) FILTER (WHERE e.points > 0) < now() - make_interval(days => p.valid_days)
      THEN least(0, sum(e.points))
    ELSE sum(e.points) END::int
    FROM points_entries e
    LEFT JOIN points_programs p ON p.tenant_id = e.tenant_id
   WHERE e.customer_id = customer
   GROUP BY p.valid_days
$$;

-- Antes de somar pontos novos: dá baixa nos que já venceram (senão voltariam a valer).
CREATE FUNCTION points_expire(tenant uuid, customer uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE total int;
BEGIN
  SELECT coalesce(sum(points), 0) INTO total FROM points_entries WHERE customer_id = customer;
  IF total > 0 AND coalesce(points_balance(customer), 0) = 0 THEN
    INSERT INTO points_entries (tenant_id, customer_id, kind, points) VALUES (tenant, customer, 'expire', -total);
  END IF;
END $$;

-- O extrato acompanha o pedido por qualquer caminho (painel, entregador, finalização automática, correção):
-- concluído e pago = ganha; cancelado, reaberto ou sem pagamento = devolve. O mesmo vale para os pontos usados.
CREATE FUNCTION sync_order_points() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prog points_programs;
  had  points_entries;
  r    int;
  base int;
  pts  int;
BEGIN
  IF NEW.customer_id IS NOT NULL AND NEW.points_used > 0 AND NEW.discount_cents > 0 AND NEW.status <> 'cancelled' THEN
    INSERT INTO points_entries (tenant_id, customer_id, order_id, kind, points, reason)
    VALUES (NEW.tenant_id, NEW.customer_id, NEW.id, 'redeem', -NEW.points_used, NEW.points_reward)
    ON CONFLICT (order_id, kind) DO UPDATE SET customer_id = EXCLUDED.customer_id, points = EXCLUDED.points;
  ELSIF TG_OP = 'UPDATE' THEN
    DELETE FROM points_entries WHERE order_id = NEW.id AND kind = 'redeem';
  END IF;

  IF NEW.customer_id IS NOT NULL AND NEW.status = 'completed' AND NEW.is_paid
     AND NEW.channel::text IN ('catalog', 'totem', 'counter', 'phone', 'whatsapp', 'instagram', 'facebook') THEN
    SELECT * INTO had FROM points_entries WHERE order_id = NEW.id AND kind = 'earn';
    IF FOUND THEN
      r := had.rate;
    ELSE
      SELECT * INTO prog FROM points_programs WHERE tenant_id = NEW.tenant_id AND is_active;
      IF FOUND AND NEW.placed_at >= prog.starts_at AND (prog.count_store_orders OR NEW.channel::text IN ('catalog', 'totem')) THEN
        r := prog.points_per_real;
      END IF;
    END IF;
    IF r IS NOT NULL THEN
      -- só produtos, já com o desconto (frete grátis não desconta dos produtos)
      base := NEW.subtotal_cents - CASE
        WHEN NEW.points_used > 0 AND NEW.points_reward_kind = 'free_delivery' THEN 0
        WHEN NEW.coupon_id IS NOT NULL AND EXISTS (SELECT 1 FROM coupons c WHERE c.id = NEW.coupon_id AND c.type = 'free_delivery') THEN 0
        ELSE NEW.discount_cents END;
      pts := floor(greatest(base, 0)::numeric * r / 100);
      IF pts > 0 THEN
        IF had.id IS NULL THEN PERFORM points_expire(NEW.tenant_id, NEW.customer_id); END IF;
        INSERT INTO points_entries (tenant_id, customer_id, order_id, kind, points, rate)
        VALUES (NEW.tenant_id, NEW.customer_id, NEW.id, 'earn', pts, r)
        ON CONFLICT (order_id, kind) DO UPDATE SET customer_id = EXCLUDED.customer_id, points = EXCLUDED.points;
        IF had.id IS NULL AND prog.welcome_points > 0
           AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = NEW.customer_id AND o.id <> NEW.id AND o.status = 'completed')
           AND NOT EXISTS (SELECT 1 FROM points_entries e WHERE e.customer_id = NEW.customer_id AND e.kind = 'welcome') THEN
          INSERT INTO points_entries (tenant_id, customer_id, order_id, kind, points)
          VALUES (NEW.tenant_id, NEW.customer_id, NEW.id, 'welcome', prog.welcome_points);
        END IF;
        UPDATE points_entries SET customer_id = NEW.customer_id WHERE order_id = NEW.id AND kind = 'welcome' AND customer_id <> NEW.customer_id;
      ELSE
        DELETE FROM points_entries WHERE order_id = NEW.id AND kind IN ('earn', 'welcome');
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    DELETE FROM points_entries WHERE order_id = NEW.id AND kind IN ('earn', 'welcome');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER orders_points_ins AFTER INSERT ON orders FOR EACH ROW EXECUTE FUNCTION sync_order_points();
CREATE TRIGGER orders_points_upd AFTER UPDATE ON orders FOR EACH ROW
  WHEN ((OLD.status, OLD.is_paid, OLD.customer_id, OLD.subtotal_cents, OLD.discount_cents, OLD.points_used, OLD.channel)
     IS DISTINCT FROM (NEW.status, NEW.is_paid, NEW.customer_id, NEW.subtotal_cents, NEW.discount_cents, NEW.points_used, NEW.channel))
  EXECUTE FUNCTION sync_order_points();
