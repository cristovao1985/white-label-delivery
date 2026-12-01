#!/bin/sh
# Produção: cria o role da API na primeira inicialização do volume do Postgres.
# A senha vem de APP_DB_PASSWORD (nunca fica no repositório).
# O role NÃO é superusuário e NÃO tem BYPASSRLS: as políticas de Row Level Security valem para a API.
set -e

if [ -z "$APP_DB_PASSWORD" ]; then
  echo "APP_DB_PASSWORD não definida" >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v pw="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE app_user LOGIN PASSWORD :'pw';
SQL
