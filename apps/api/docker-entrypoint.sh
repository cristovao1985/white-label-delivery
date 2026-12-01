#!/bin/sh
# Antes de subir a API, aplica as migrations pendentes (se RUN_MIGRATIONS=true).
# As migrations usam MIGRATIONS_DATABASE_URL (dono das tabelas); a API usa DATABASE_URL (app_user, sem BYPASSRLS).
set -e

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  if [ -z "$MIGRATIONS_DATABASE_URL" ]; then
    echo "RUN_MIGRATIONS=true mas MIGRATIONS_DATABASE_URL não foi definida" >&2
    exit 1
  fi
  echo "Aplicando migrations…"
  node scripts/migrate.mjs
fi

exec "$@"
