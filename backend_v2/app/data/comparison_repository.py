"""Persistence for normal and demo comparisons in distinct namespaces."""

from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from app.core.context import DEFAULT_WORKSPACE_ID
from app.data.database import DatabaseConnection, DatabaseTarget, connection as open_connection
from app.models.comparison import ScheduleComparison


class ComparisonRepository:
    WORKSPACE_ID = DEFAULT_WORKSPACE_ID
    DEMO_ID = "urbanbrew-cafe-v1"

    def __init__(self, database_path: DatabaseTarget) -> None:
        self.database_path = database_path

    @contextmanager
    def _connection(self) -> Iterator[DatabaseConnection]:
        with open_connection(self.database_path) as connection:
            yield connection

    def initialize(self) -> None:
        with self._connection() as connection:
            if connection.is_postgres:
                return
            connection.execute("""CREATE TABLE IF NOT EXISTS comparisons (
                scope TEXT PRIMARY KEY CHECK(scope IN ('workspace', 'demo')),
                owner_id TEXT NOT NULL,
                schedule_id TEXT NOT NULL,
                comparison_json TEXT NOT NULL,
                generated_at TEXT NOT NULL
            )""")

    def save(self, scope: str, owner_id: str, value: ScheduleComparison) -> None:
        with self._connection() as connection:
            connection.execute("""INSERT INTO comparisons(scope, owner_id, schedule_id, comparison_json, generated_at)
                VALUES (?, ?, ?, ?, ?) ON CONFLICT(scope) DO UPDATE SET owner_id=excluded.owner_id,
                schedule_id=excluded.schedule_id, comparison_json=excluded.comparison_json,
                generated_at=excluded.generated_at""",
                (scope, owner_id, value.optimized.id, value.model_dump_json(), value.generated_at.isoformat()))

    def get(self, scope: str, owner_id: str) -> ScheduleComparison | None:
        with self._connection() as connection:
            row = connection.execute("SELECT comparison_json FROM comparisons WHERE scope=? AND owner_id=?",
                                     (scope, owner_id)).fetchone()
        return ScheduleComparison.model_validate_json(row["comparison_json"]) if row else None

    def delete_demo(self) -> bool:
        with self._connection() as connection:
            cursor = connection.execute("DELETE FROM comparisons WHERE scope='demo' AND owner_id=?", (self.DEMO_ID,))
        return cursor.rowcount > 0
