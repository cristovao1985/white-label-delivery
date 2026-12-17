-- Finalizar sozinho o pedido esquecido em aberto há mais de 24 horas (a loja liga em Lojas → Dados).
ALTER TABLE stores ADD COLUMN auto_finish_orders boolean NOT NULL DEFAULT false;

-- o histórico do pedido também guarda o motivo de uma conclusão automática
CREATE OR REPLACE FUNCTION orders_status_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    CASE NEW.status
      WHEN 'preparing' THEN NEW.preparing_at  := COALESCE(NEW.preparing_at, now());
      WHEN 'dispatch'  THEN NEW.dispatched_at := COALESCE(NEW.dispatched_at, now());
      WHEN 'completed' THEN NEW.completed_at  := COALESCE(NEW.completed_at, now());
      WHEN 'cancelled' THEN NEW.cancelled_at  := COALESCE(NEW.cancelled_at, now());
      ELSE NULL;
    END CASE;
    INSERT INTO order_status_history (tenant_id, order_id, from_status, to_status, changed_by, reason)
    VALUES (NEW.tenant_id, NEW.id,
            CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END,
            NEW.status,
            NULLIF(current_setting('app.user_id', true), '')::uuid,
            CASE NEW.status WHEN 'cancelled' THEN NEW.cancel_reason
                            WHEN 'completed' THEN NULLIF(current_setting('app.finish_reason', true), '') END);
  END IF;
  RETURN NEW;
END $$;

-- Pedidos vencidos de todas as lojas que ligaram a opção. Agendado conta a partir da data marcada;
-- reaberto pela loja ganha mais 24 horas. Só devolve os ids: quem altera é a API, loja por loja (RLS).
CREATE FUNCTION orders_to_auto_finish(max_rows int) RETURNS TABLE (tenant_id uuid, order_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.tenant_id, o.id
    FROM orders o
    JOIN stores s ON s.id = o.store_id AND s.auto_finish_orders
   WHERE o.status IN ('placed', 'preparing', 'dispatch')
     AND greatest(o.placed_at, o.scheduled_for) < now() - interval '24 hours'
     AND NOT EXISTS (
       SELECT 1 FROM order_status_history h
        WHERE h.order_id = o.id AND h.from_status IN ('completed', 'cancelled') AND h.created_at > now() - interval '24 hours')
   ORDER BY o.placed_at
   LIMIT max_rows
$$;
REVOKE ALL ON FUNCTION orders_to_auto_finish(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orders_to_auto_finish(int) TO app_user;
