#!/bin/sh
(
set -eu
printf '%s' "$APP_DB_PASSWORD" | grep -Eq '^[0-9a-f]{64}$'
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv app_password APP_DB_PASSWORD
CREATE ROLE flowforge LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
ALTER DATABASE flowforge OWNER TO flowforge;
SQL
)
