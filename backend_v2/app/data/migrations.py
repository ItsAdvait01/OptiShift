"""Versioned PostgreSQL schema migrations for the production database path."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from app.data.database import DatabaseConnection, connection as open_connection


MIGRATIONS_DIR = Path(__file__).resolve().parents[2] / "migrations"
MIGRATION_LOCK_ID = 8_795_116_042


def run_postgres_migrations(database_url: str, migrations_dir: Path = MIGRATIONS_DIR) -> None:
    """Apply ordered SQL migrations under a PostgreSQL advisory lock."""
    migration_files = sorted(migrations_dir.glob("*.sql"))
    with open_connection(database_url) as connection:
        connection.execute("SELECT pg_advisory_lock(%s)", (MIGRATION_LOCK_ID,))
        try:
            connection.execute(
                """CREATE TABLE IF NOT EXISTS schema_migrations (
                       version TEXT PRIMARY KEY,
                       applied_at TEXT NOT NULL
                   )"""
            )
            applied = {
                row["version"]
                for row in connection.execute("SELECT version FROM schema_migrations").fetchall()
            }
            for migration in migration_files:
                version = migration.stem
                if version in applied:
                    continue
                connection.executescript(migration.read_text(encoding="utf-8"))
                connection.execute(
                    "INSERT INTO schema_migrations(version, applied_at) VALUES (%s, %s)",
                    (version, datetime.now(timezone.utc).isoformat()),
                )
            connection.execute("SELECT pg_advisory_unlock(%s)", (MIGRATION_LOCK_ID,))
        except Exception:
            # The surrounding connection context rolls the transaction back;
            # PostgreSQL releases the advisory lock when the connection closes.
            raise
