-- Setor de preparo "Churrasqueira" (grill): restaurante com impressora própria na brasa.
ALTER TABLE categories DROP CONSTRAINT categories_kitchen_station_check;
ALTER TABLE categories ADD CONSTRAINT categories_kitchen_station_check
  CHECK (kitchen_station IN ('kitchen', 'kitchen2', 'grill', 'bar', 'none'));
ALTER TABLE kitchen_devices DROP CONSTRAINT kitchen_devices_station_check;
ALTER TABLE kitchen_devices ADD CONSTRAINT kitchen_devices_station_check
  CHECK (station IN ('all', 'kitchen', 'kitchen2', 'grill', 'bar'));
