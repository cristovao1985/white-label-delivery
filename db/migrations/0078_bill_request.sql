-- "Pedir a conta": o garçom avisa pelo celular e o caixa vê a mesa em destaque.
ALTER TABLE orders ADD COLUMN bill_requested_at timestamptz;

-- O aviso ao vivo diz quando a conta acabou de ser pedida (e de qual mesa), para o caixa tocar o som.
CREATE OR REPLACE FUNCTION notify_order_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  payload jsonb := jsonb_build_object(
    'op', TG_OP,
    'tenantId', NEW.tenant_id,
    'storeId', NEW.store_id,
    'orderId', NEW.id,
    'number', NEW.number,
    'status', NEW.status,
    'channel', NEW.channel
  );
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.bill_requested_at IS NULL AND NEW.bill_requested_at IS NOT NULL THEN
      payload := payload || jsonb_build_object('bill', true, 'tableLabel', NEW.table_label);
    END IF;
  END IF;
  PERFORM pg_notify('order_events', payload::text);
  RETURN NULL;
END $$;
