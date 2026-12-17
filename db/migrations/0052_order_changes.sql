-- Alterações em pedido já encerrado ou de caixa já fechado: quem mudou, quando, por quê e o antes/depois.
-- O caixa fechado é recalculado quando um pedido dele muda; este registro explica a diferença.
CREATE TABLE order_changes (
  id          bigserial PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  store_id    uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  order_id    uuid NOT NULL,
  changed_by  uuid REFERENCES users(id) ON DELETE SET NULL,  -- vazio = sistema ou plataforma
  reason      text CHECK (char_length(reason) <= 300),
  before      jsonb NOT NULL,   -- só os campos que mudaram
  after       jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX ON order_changes (order_id, created_at);
CREATE INDEX ON order_changes (store_id, created_at);

ALTER TABLE order_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON order_changes
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY store_scope ON order_changes AS RESTRICTIVE
  USING (app_store_allowed(store_id)) WITH CHECK (app_store_allowed(store_id));
-- só acrescenta: ninguém edita nem apaga o registro pela API
GRANT SELECT, INSERT ON order_changes TO app_user;
GRANT USAGE ON SEQUENCE order_changes_id_seq TO app_user;

-- No banco, para pegar todo caminho (painel, aplicativo do entregador, plataformas, baixa do fiado).
CREATE FUNCTION log_order_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb;
  n jsonb;
  was_closed boolean := OLD.status IN ('completed', 'cancelled');
  b jsonb;
  a jsonb;
BEGIN
  o := jsonb_build_object('totalCents', OLD.total_cents, 'paymentMethod', OLD.payment_method);
  n := jsonb_build_object('totalCents', NEW.total_cents, 'paymentMethod', NEW.payment_method);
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
GRANT EXECUTE ON FUNCTION log_order_change() TO app_user;
CREATE TRIGGER orders_log_change AFTER UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION log_order_change();
