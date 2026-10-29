#!/bin/sh

set -eu

: "${OPTISHIFT_APP_USER:?OPTISHIFT_APP_USER is required}"
: "${OPTISHIFT_APP_PASSWORD:?OPTISHIFT_APP_PASSWORD is required}"
: "${OPTISHIFT_MIGRATION_USER:?OPTISHIFT_MIGRATION_USER is required}"
: "${OPTISHIFT_MIGRATION_PASSWORD:?OPTISHIFT_MIGRATION_PASSWORD is required}"

psql \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set=app_user="$OPTISHIFT_APP_USER" \
  --set=app_password="$OPTISHIFT_APP_PASSWORD" \
  --set=migration_user="$OPTISHIFT_MIGRATION_USER" \
  --set=migration_password="$OPTISHIFT_MIGRATION_PASSWORD" <<'EOSQL'
\o /dev/null
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'app_user', :'app_password')
WHERE NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = :'app_user'
);
\gexec

SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', :'app_user', :'app_password');
\gexec

SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'migration_user', :'migration_password')
WHERE NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = :'migration_user'
);
\gexec

SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', :'migration_user', :'migration_password');
\gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'app_user');
\gexec

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'migration_user');
\gexec

SELECT format('ALTER SCHEMA public OWNER TO %I', :'migration_user');
\gexec

SELECT format('GRANT USAGE ON SCHEMA public TO %I', :'app_user');
\gexec

SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'migration_user');
\gexec

SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE, REFERENCES ON TABLES TO %I', :'migration_user', :'app_user');
\gexec

SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO %I', :'migration_user', :'app_user');
\gexec
EOSQL
