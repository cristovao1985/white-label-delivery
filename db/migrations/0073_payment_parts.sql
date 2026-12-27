-- Pedido pago em mais de uma forma, ou por mais de uma pessoa (cada uma paga a sua parte e a conta continua aberta).
-- payment_parts: [{ id?, method, cents, name?, at? }]. Vazio = uma forma só.
--   pedido a receber: o que já foi recebido até agora (o resto é o que falta).
--   pedido pago: as partes somam o total, e payment_method é a maior delas.
ALTER TABLE orders ADD COLUMN payment_parts jsonb
  CHECK (payment_parts IS NULL OR (jsonb_typeof(payment_parts) = 'array' AND jsonb_array_length(payment_parts) BETWEEN 1 AND 40));

CREATE FUNCTION payment_parts_cents(parts jsonb) RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(sum((p ->> 'cents')::int), 0)::int FROM jsonb_array_elements(coalesce(parts, '[]'::jsonb)) p
$$;
GRANT EXECUTE ON FUNCTION payment_parts_cents(jsonb) TO app_user;

-- No banco, para valer em todo caminho: as partes de um pedido pago sempre somam o total.
CREATE FUNCTION keep_payment_parts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  same boolean := NEW.payment_parts IS NOT DISTINCT FROM OLD.payment_parts;
  rest int;
  i int;
  cents int;
BEGIN
  IF NOT NEW.is_paid THEN
    -- desmarcou o pago: volta a dever tudo. Ainda a receber: fica o que já entrou.
    IF OLD.is_paid THEN NEW.payment_parts := NULL; END IF;
    RETURN NEW;
  END IF;
  IF NOT same THEN RETURN NEW; END IF;
  IF NOT OLD.is_paid THEN
    -- fechou a conta: o que faltava entra na forma escolhida agora
    rest := NEW.total_cents - payment_parts_cents(NEW.payment_parts);
    IF rest > 0 THEN
      NEW.payment_parts := NEW.payment_parts || jsonb_build_array(jsonb_build_object('method', NEW.payment_method, 'cents', rest));
    END IF;
    SELECT p ->> 'method' INTO NEW.payment_method FROM jsonb_array_elements(NEW.payment_parts) p ORDER BY (p ->> 'cents')::int DESC LIMIT 1;
    RETURN NEW;
  END IF;
  -- trocou a forma depois de pago: vale a forma única
  IF NEW.payment_method IS DISTINCT FROM OLD.payment_method THEN
    NEW.payment_parts := NULL;
  -- total corrigido depois de pago: a diferença fica na forma principal
  ELSIF NEW.total_cents <> OLD.total_cents THEN
    SELECT n - 1, (p ->> 'cents')::int + NEW.total_cents - OLD.total_cents INTO i, cents
      FROM jsonb_array_elements(NEW.payment_parts) WITH ORDINALITY x(p, n) ORDER BY (p ->> 'cents')::int DESC LIMIT 1;
    IF cents > 0 THEN NEW.payment_parts := jsonb_set(NEW.payment_parts, ARRAY[i::text, 'cents'], to_jsonb(cents));
    ELSE NEW.payment_parts := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_payment_parts BEFORE UPDATE ON orders FOR EACH ROW
  WHEN (NEW.payment_parts IS NOT NULL) EXECUTE FUNCTION keep_payment_parts();

-- o registro de alterações (0052) passa a guardar também a divisão
CREATE OR REPLACE FUNCTION log_order_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb;
  n jsonb;
  was_closed boolean := OLD.status IN ('completed', 'cancelled');
  b jsonb;
  a jsonb;
BEGIN
  o := jsonb_build_object('totalCents', OLD.total_cents, 'paymentMethod', OLD.payment_method, 'paymentParts', OLD.payment_parts);
  n := jsonb_build_object('totalCents', NEW.total_cents, 'paymentMethod', NEW.payment_method, 'paymentParts', NEW.payment_parts);
  -- seguir o caminho normal (entrega → concluído) não é alteração
  IF was_closed OR NEW.status = 'cancelled' THEN
    o := o || jsonb_build_object('status', OLD.status);
    n := n || jsonb_build_object('status', NEW.status);
  END IF;
  IF was_closed THEN
    o := o || jsonb_build_object('customerName', OLD.customer_name, 'customerPhone', OLD.customer_phone, 'notes', OLD.notes,
      'discountCents', OLD.discount_cents, 'deliveryFeeCents', OLD.delivery_fee_cents, 'extraFeeCents', OLD.extra_fee_cents);
    n := n || jsonb_build_object('customerName', NEW.customer_name, 'customerPhone', NEW.customer_phone, 'notes', NEW.notes,
      'discountCents', NEW.discount_cents, 'deliveryFeeCents', NEW.delivery_fee_cents, 'extraFeeCents', NEW.extra_fee_cents);
  END IF;
  IF o = n THEN RETURN NULL; END IF;
  IF NOT was_closed AND NOT EXISTS (
    SELECT 1 FROM cash_registers r WHERE r.store_id = NEW.store_id AND r.closed_at > NEW.placed_at
  ) THEN
    RETURN NULL;
  END IF;
  SELECT jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) INTO b, a
    FROM jsonb_object_keys(o) k WHERE o -> k IS DISTINCT FROM n -> k;
  INSERT INTO order_changes (tenant_id, store_id, order_id, changed_by, reason, before, after)
  VALUES (NEW.tenant_id, NEW.store_id, NEW.id, NULLIF(current_setting('app.user_id', true), '')::uuid,
          coalesce(NULLIF(current_setting('app.change_reason', true), ''), CASE WHEN NEW.status = 'cancelled' THEN left(NEW.cancel_reason, 300) END), b, a);
  RETURN NULL;
END $$;
