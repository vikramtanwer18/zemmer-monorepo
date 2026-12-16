#!/bin/sh
# Runs once, when the Postgres data volume is first created (official image entrypoint).
# Creates the three roles the app expects (see packages/db migrations), none of them superuser:
#   gym_owner     owns the schema; used only by migrations (tools container)
#   gym_app       web + worker; row-level security applies
#   gym_platform  admin console; platform schema only
# Passwords come from the container environment (infra/hostinger/.env) and are passed as psql
# variables, so they never appear in a file or in `ps` output.
set -eu

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v owner_pw="$GYM_OWNER_PASSWORD" \
  -v app_pw="$GYM_APP_PASSWORD" \
  -v platform_pw="$GYM_PLATFORM_PASSWORD" <<'SQL'
CREATE ROLE gym_owner LOGIN PASSWORD :'owner_pw' NOSUPERUSER NOCREATEDB CREATEROLE NOBYPASSRLS;
CREATE ROLE gym_app LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE gym_platform LOGIN PASSWORD :'platform_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

ALTER DATABASE gym OWNER TO gym_owner;
REVOKE ALL ON DATABASE gym FROM PUBLIC;
GRANT CONNECT ON DATABASE gym TO gym_app, gym_platform;
SQL

echo "roles gym_owner, gym_app, gym_platform created"
