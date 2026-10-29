"""Copy a SQLite workspace database into an already-migrated PostgreSQL DB.

The target must be empty apart from ``schema_migrations``. The default is a
dry run, which reports source rows and checks the target shape without writing.
Use ``--apply`` only with a disposable PostgreSQL database.
"""

from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path
from typing import Any

from app.data.database import connection as open_connection


TABLE_ORDER = (
    "workspaces",
    "users",
    "workspace_memberships",
    "sessions",
    "invitations",
    "employees",
    "shift_templates",
    "dated_shifts",
    "staffing_requirements",
    "tasks",
    "scheduling_rules",
    "audit_events",
    "retention_policies",
    "schedule_runs",
    "current_schedules",
    "schedule_versions",
    "current_published_schedules",
    "leave_requests",
    "comparisons",
)


def _source_rows(source: sqlite3.Connection, table: str) -> tuple[list[str], list[tuple[Any, ...]]]:
    columns = [row[1] for row in source.execute(f"PRAGMA table_info({table})").fetchall()]
    if not columns:
        return [], []
    rows = source.execute(f"SELECT {', '.join(columns)} FROM {table}").fetchall()
    return columns, rows


def _target_columns(connection: Any, table: str) -> list[str]:
    rows = connection.execute(
        """SELECT column_name FROM information_schema.columns
           WHERE table_schema = current_schema() AND table_name = %s
           ORDER BY ordinal_position""",
        (table,),
    ).fetchall()
    return [row["column_name"] for row in rows]


def copy_database(source_path: Path, target_url: str, *, apply: bool) -> dict[str, int]:
    with sqlite3.connect(source_path) as source:
        counts: dict[str, int] = {}
        source_data: dict[str, tuple[list[str], list[tuple[Any, ...]]]] = {}
        for table in TABLE_ORDER:
            columns, rows = _source_rows(source, table)
            if columns:
                source_data[table] = (columns, rows)
                counts[table] = len(rows)

        with open_connection(target_url) as target:
            migration = target.execute(
                "SELECT version FROM schema_migrations WHERE version = %s",
                ("001_initial",),
            ).fetchone()
            if migration is None:
                raise SystemExit("target is missing the 001_initial PostgreSQL migration")

            for table, (columns, rows) in source_data.items():
                target_columns = _target_columns(target, table)
                missing = sorted(set(columns) - set(target_columns))
                if missing:
                    raise SystemExit(f"target table {table} is missing columns: {missing}")
                existing = int(
                    target.execute(f"SELECT COUNT(*) AS count FROM {table}").fetchone()["count"]
                )
                if apply and existing:
                    raise SystemExit(f"target table {table} is not empty ({existing} rows)")
                if apply:
                    placeholders = ", ".join("%s" for _ in columns)
                    for row in rows:
                        target.execute(
                            f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({placeholders})",
                            row,
                        )
        return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="SQLite database file")
    parser.add_argument("--target-url", required=True, help="PostgreSQL target URL")
    parser.add_argument("--apply", action="store_true", help="write into the empty target")
    args = parser.parse_args()
    if not args.source.is_file():
        raise SystemExit(f"SQLite source does not exist: {args.source}")
    counts = copy_database(args.source, args.target_url, apply=args.apply)
    mode = "applied" if args.apply else "dry-run"
    print(f"SQLite to PostgreSQL {mode} passed: " + ", ".join(
        f"{table}={count}" for table, count in counts.items()
    ))


if __name__ == "__main__":
    main()
