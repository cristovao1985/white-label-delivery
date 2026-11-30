-- Avisa a API (LISTEN order_events) sempre que um pedido é criado ou alterado.
-- A API repassa o aviso em tempo real para os painéis abertos (kanban).
-- Funciona com várias instâncias da API: cada uma escuta o mesmo canal do Postgres.
CREATE FUNCTION notify_order_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify(
    'order_events',
    json_build_object(
      'op', TG_OP,
      'tenantId', NEW.tenant_id,
      'storeId', NEW.store_id,
      'orderId', NEW.id,
      'number', NEW.number,
      'status', NEW.status,
      'channel', NEW.channel
    )::text
  );
  RETURN NULL;
END $$;

CREATE TRIGGER orders_notify
  AFTER INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION notify_order_event();

GRANT EXECUTE ON FUNCTION notify_order_event() TO app_user;
