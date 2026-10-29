#!/bin/sh

set -eu

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 BACKUP_SQL_PATH" >&2
  exit 2
fi

backup_path=$1
compose_file=${OPTISHIFT_COMPOSE_FILE:-docker-compose.local-staging.yml}
bootstrap_user=${POSTGRES_BOOTSTRAP_USER:-optishift_admin}
database_name=${POSTGRES_DB:-optishift_staging}
bootstrap_password=${POSTGRES_BOOTSTRAP_PASSWORD:?Set POSTGRES_BOOTSTRAP_PASSWORD in the shell}
restore_database="${database_name}_restore_$(date +%Y%m%d%H%M%S)"

mkdir -p "$(dirname "$backup_path")"

docker compose -f "$compose_file" exec -T \
  -e PGPASSWORD="$bootstrap_password" postgres \
  pg_dump --username="$bootstrap_user" --dbname="$database_name" \
  --format=plain --no-owner --no-acl > "$backup_path"

cleanup() {
  docker compose -f "$compose_file" exec -T \
    -e PGPASSWORD="$bootstrap_password" postgres \
    dropdb --if-exists --username="$bootstrap_user" "$restore_database" >/dev/null
}
trap cleanup EXIT INT TERM

docker compose -f "$compose_file" exec -T \
  -e PGPASSWORD="$bootstrap_password" postgres \
  createdb --username="$bootstrap_user" "$restore_database"

docker compose -f "$compose_file" exec -T \
  -e PGPASSWORD="$bootstrap_password" postgres \
  psql --username="$bootstrap_user" --dbname="$restore_database" < "$backup_path" >/dev/null

migration_count=$(docker compose -f "$compose_file" exec -T \
  -e PGPASSWORD="$bootstrap_password" postgres \
  psql --tuples-only --no-align --username="$bootstrap_user" --dbname="$restore_database" \
  --command="SELECT COUNT(*) FROM schema_migrations WHERE version = '001_initial';" \
  | tr -d '[:space:]')

workspace_count=$(docker compose -f "$compose_file" exec -T \
  -e PGPASSWORD="$bootstrap_password" postgres \
  psql --tuples-only --no-align --username="$bootstrap_user" --dbname="$restore_database" \
  --command="SELECT COUNT(*) FROM workspaces;" \
  | tr -d '[:space:]')

[ "$migration_count" = "1" ] || {
  echo "Restore verification failed: 001_initial is missing" >&2
  exit 1
}
[ "$workspace_count" -ge 1 ] || {
  echo "Restore verification failed: no workspace rows were restored" >&2
  exit 1
}

echo "PostgreSQL backup/restore passed: $backup_path ($workspace_count workspace row(s))"
