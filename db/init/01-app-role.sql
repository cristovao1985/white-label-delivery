-- Executado só na primeira criação do volume (ambiente de desenvolvimento).
-- A API conecta com este role, que NÃO é superusuário e NÃO tem BYPASSRLS,
-- então as políticas de Row Level Security valem para ela.
CREATE ROLE app_user LOGIN PASSWORD 'app_user';
