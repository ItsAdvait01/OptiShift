"""Small database boundary shared by the SQLite and PostgreSQL backends.

The domain repositories remain responsible for business persistence. This
module owns connection selection, placeholder normalization, transaction
compatibility, and the few SQLite introspection calls that cannot be sent to
PostgreSQL unchanged.
"""

from __future__ import annotations

import re
import sqlite3
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Iterator

import psycopg
from psycopg.rows import dict_row

DatabaseTarget = Path | str
_active_transaction: ContextVar[tuple[str, "DatabaseConnection"] | None] = ContextVar(
    "optishift_active_transaction", default=None
)


def _target_key(target: DatabaseTarget) -> str:
    return str(target)


class _NoOpCursor:
    rowcount = 0

    def fetchone(self) -> None:
        return None

    def fetchall(self) -> list[Any]:
        return []


class DatabaseConnection:
    """Connection wrapper preserving the repository's small DB contract."""

    def __init__(self, target: DatabaseTarget, *, timeout: float = 5) -> None:
        self.target = target
        self.is_postgres = isinstance(target, str) and target.startswith(("postgres://", "postgresql://"))
        if self.is_postgres:
            self._connection = psycopg.connect(target, row_factory=dict_row)
        else:
            path = Path(target)
            path.parent.mkdir(parents=True, exist_ok=True)
            self._connection = sqlite3.connect(
                path, timeout=timeout, check_same_thread=False
            )
            self._connection.row_factory = sqlite3.Row
            self._connection.execute("PRAGMA foreign_keys = ON")

    @property
    def row_factory(self) -> object:
        return getattr(self._connection, "row_factory", None)

    @row_factory.setter
    def row_factory(self, value: object) -> None:
        # PostgreSQL is always configured with dict_row; SQLite callers retain
        # their existing sqlite3.Row assignment.
        if not self.is_postgres:
            self._connection.row_factory = value

    def execute(self, query: str, parameters: tuple[Any, ...] = ()) -> Any:
        normalized = query.strip()
        upper = normalized.upper()
        if self.is_postgres and upper.startswith("PRAGMA FOREIGN_KEYS"):
            return _NoOpCursor()
        if upper == "BEGIN IMMEDIATE":
            if self.is_postgres:
                # A psycopg connection already owns the transaction opened by
                # the preceding read; the surrounding context commits it.
                return _NoOpCursor()
            normalized = "BEGIN IMMEDIATE"
        elif upper == "BEGIN IMMEDIATE;":
            if self.is_postgres:
                return _NoOpCursor()
            normalized = "BEGIN IMMEDIATE;"

        if self.is_postgres:
            normalized = normalized.replace("?", "%s")
        try:
            return self._connection.execute(normalized, parameters)
        except psycopg.IntegrityError as error:
            # Existing repositories map sqlite3.IntegrityError to domain
            # conflicts. Preserve that public behavior across both backends.
            raise sqlite3.IntegrityError(str(error)) from error

    def executescript(self, script: str) -> None:
        if not self.is_postgres:
            self._connection.executescript(script)
            return
        for statement in re.split(r";\s*(?:\n|$)", script):
            if statement.strip():
                self.execute(statement)

    def table_columns(self, table: str) -> set[str]:
        if self.is_postgres:
            rows = self.execute(
                """SELECT column_name FROM information_schema.columns
                   WHERE table_schema = current_schema() AND table_name = %s""",
                (table,),
            ).fetchall()
            return {row["column_name"] for row in rows}
        rows = self._connection.execute(f"PRAGMA table_info({table})").fetchall()
        return {row["name"] for row in rows}

    def commit(self) -> None:
        self._connection.commit()

    def rollback(self) -> None:
        self._connection.rollback()

    def close(self) -> None:
        self._connection.close()


@contextmanager
def connection(target: DatabaseTarget) -> Iterator[DatabaseConnection]:
    """Yield a transaction-scoped connection and always close it."""
    active = _active_transaction.get()
    if active is not None and active[0] == _target_key(target):
        yield active[1]
        return

    database = DatabaseConnection(target)
    try:
        yield database
        database.commit()
    except Exception:
        database.rollback()
        raise
    finally:
        database.close()


@contextmanager
def transaction(target: DatabaseTarget) -> Iterator[DatabaseConnection]:
    """Run all repository calls for one request in one database transaction."""
    active = _active_transaction.get()
    if active is not None and active[0] == _target_key(target):
        yield active[1]
        return

    database = DatabaseConnection(target)
    token = _active_transaction.set((_target_key(target), database))
    try:
        yield database
        database.commit()
    except Exception:
        database.rollback()
        raise
    finally:
        _active_transaction.reset(token)
        database.close()
