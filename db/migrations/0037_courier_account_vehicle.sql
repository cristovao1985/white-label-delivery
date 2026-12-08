-- Veículo informado pelo próprio entregador no app. Vale para todas as lojas dele:
-- ao aprovar (e a cada troca), tipo e placa são copiados para o cadastro dele em Entregadores.
-- Contas antigas ficam sem veículo até ele preencher (o app pede).

ALTER TABLE courier_accounts
  ADD COLUMN vehicle             vehicle_type,
  ADD COLUMN vehicle_plate       text CHECK (vehicle_plate ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'), -- antiga ou Mercosul, sem traço
  ADD COLUMN vehicle_model       text CHECK (char_length(vehicle_model) <= 40),
  ADD COLUMN vehicle_color       text CHECK (char_length(vehicle_color) <= 20),
  ADD COLUMN vehicle_updated_at  timestamptz,
  -- moto e carro precisam de placa
  ADD CONSTRAINT courier_accounts_plate_required CHECK (vehicle IS NULL OR vehicle NOT IN ('motorcycle', 'car') OR vehicle_plate IS NOT NULL);
