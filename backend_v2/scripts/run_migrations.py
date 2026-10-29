"""Apply PostgreSQL migrations using the dedicated migration role."""

from __future__ import annotations

import os

from app.data.migrations import run_postgres_migrations


def main() -> None:
    database_url = os.getenv("OPTISHIFT_DATABASE_URL")
    if not database_url or not database_url.startswith(("postgres://", "postgresql://")):
        raise SystemExit("OPTISHIFT_DATABASE_URL must be a PostgreSQL URL")
    run_postgres_migrations(database_url)
    print("PostgreSQL migrations applied")


if __name__ == "__main__":
    main()
