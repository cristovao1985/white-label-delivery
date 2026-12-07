-- Última posição do entregador durante a rota (enviada pela página da rota a cada 2 minutos).
-- Só a mais recente: não guardamos o trajeto. O painel só mostra enquanto a rota está em andamento.
ALTER TABLE deliveries
  ADD COLUMN courier_lat double precision CHECK (courier_lat BETWEEN -90 AND 90),
  ADD COLUMN courier_lng double precision CHECK (courier_lng BETWEEN -180 AND 180),
  ADD COLUMN courier_accuracy_m int CHECK (courier_accuracy_m >= 0),
  ADD COLUMN courier_seen_at timestamptz;

-- Rota encerrada (entregue, falhou ou voltou para a fila): apaga a posição, que só serve durante a entrega.
CREATE FUNCTION deliveries_clear_courier_position() RETURNS trigger AS $$
BEGIN
  IF NEW.status NOT IN ('assigned', 'on_route') THEN
    NEW.courier_lat := NULL;
    NEW.courier_lng := NULL;
    NEW.courier_accuracy_m := NULL;
    NEW.courier_seen_at := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER deliveries_clear_courier_position
  BEFORE UPDATE OF status ON deliveries
  FOR EACH ROW EXECUTE FUNCTION deliveries_clear_courier_position();
