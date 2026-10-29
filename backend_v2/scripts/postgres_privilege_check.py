"""Verify the local PostgreSQL migration/runtime privilege boundary."""

from __future__ import annotations

import os

import psycopg


def main() -> None:
    admin_url = os.getenv("OPTISHIFT_DATABASE_ADMIN_URL")
    if not admin_url:
        raise SystemExit("OPTISHIFT_DATABASE_ADMIN_URL is required")
    app_user = os.getenv("POSTGRES_APP_USER", "optishift_app")
    migration_user = os.getenv("POSTGRES_MIGRATION_USER", "optishift_migrator")

    with psycopg.connect(admin_url) as connection:
        app = connection.execute(
            """SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication,
                      rolbypassrls FROM pg_roles WHERE rolname = %s""",
            (app_user,),
        ).fetchone()
        if app is None:
            raise SystemExit(f"application role is missing: {app_user}")
        if any(app):
            raise SystemExit(f"application role has elevated flags: {app_user}")

        migration = connection.execute(
            """SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication,
                      rolbypassrls FROM pg_roles WHERE rolname = %s""",
            (migration_user,),
        ).fetchone()
        if migration is None:
            raise SystemExit(f"migration role is missing: {migration_user}")

        app_create = connection.execute(
            "SELECT has_schema_privilege(%s, 'public', 'CREATE')", (app_user,)
        ).fetchone()[0]
        migration_create = connection.execute(
            "SELECT has_schema_privilege(%s, 'public', 'CREATE')", (migration_user,)
        ).fetchone()[0]
        if app_create or not migration_create:
            raise SystemExit(
                f"schema privilege boundary failed: app_create={app_create}, "
                f"migration_create={migration_create}"
            )

    print("PostgreSQL privilege check passed: runtime DML role and migration DDL role are separated")


if __name__ == "__main__":
    main()
