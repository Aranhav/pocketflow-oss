#!/usr/bin/env bash
# Sets the login password for the API's non-superuser database role.
# Run once after migrations, with APP_DB_PASSWORD in the environment.
set -euo pipefail
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD must be set}"
CONTAINER="${PG_CONTAINER:-pocketflow-postgres}"

docker exec -i "$CONTAINER" psql -v ON_ERROR_STOP=1 -U pocketflow -d pocketflow \
  -v pw="$APP_DB_PASSWORD" <<'SQL'
ALTER ROLE pocketflow_app WITH LOGIN PASSWORD :'pw';
SQL
echo "pocketflow_app login enabled"
