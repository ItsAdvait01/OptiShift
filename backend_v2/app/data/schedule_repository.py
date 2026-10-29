"""SQLite persistence for optimizer runs and the authoritative current schedule."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator
from uuid import uuid4

from app.core.context import DEFAULT_WORKSPACE_ID, get_workspace_id
from app.data.database import DatabaseConnection, DatabaseTarget, connection as open_connection
from app.core.errors import ResourceConflict, ResourceNotFound
from app.models.schedule import (
    CurrentSchedule,
    ScheduleInputSnapshot,
    SchedulePublication,
    SchedulePublicationEnvelope,
    SchedulePublishResponse,
    ScheduleVersionSummary,
)
from app.optimizer.model import OptimizationResult


class ScheduleRepository:
    WORKSPACE_ID = DEFAULT_WORKSPACE_ID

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
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS schedule_runs (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    generated_at TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('optimal', 'infeasible', 'error')),
                    input_hash TEXT NOT NULL,
                    input_snapshot_json TEXT NOT NULL,
                    outcome_json TEXT NOT NULL,
                    schedule_json TEXT
                );
                CREATE TABLE IF NOT EXISTS current_schedules (
                    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
                    run_id TEXT NOT NULL REFERENCES schedule_runs(id)
                );
                CREATE TABLE IF NOT EXISTS schedule_versions (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    version_number INTEGER NOT NULL CHECK(version_number > 0),
                    schedule_run_id TEXT NOT NULL REFERENCES schedule_runs(id),
                    published_at TEXT NOT NULL,
                    published_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
                    published_by_name TEXT NOT NULL,
                    UNIQUE(workspace_id, version_number),
                    UNIQUE(workspace_id, schedule_run_id)
                );
                CREATE TABLE IF NOT EXISTS current_published_schedules (
                    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
                    version_id TEXT NOT NULL REFERENCES schedule_versions(id)
                );
                CREATE INDEX IF NOT EXISTS idx_schedule_versions_workspace
                    ON schedule_versions(workspace_id, version_number DESC);
                """
            )

    def save_run(
        self,
        run_id: str,
        generated_at: str,
        input_hash: str,
        snapshot: ScheduleInputSnapshot,
        outcome: OptimizationResult,
        current_schedule: CurrentSchedule | None,
    ) -> None:
        with self._connection() as connection:
            connection.execute(
                """INSERT INTO schedule_runs (
                       id, workspace_id, generated_at, status, input_hash,
                       input_snapshot_json, outcome_json, schedule_json
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    run_id,
                    get_workspace_id(),
                    generated_at,
                    outcome.status,
                    input_hash,
                    snapshot.model_dump_json(),
                    outcome.model_dump_json(),
                    current_schedule.model_dump_json() if current_schedule else None,
                ),
            )
            if current_schedule is not None:
                connection.execute(
                    """INSERT INTO current_schedules (workspace_id, run_id)
                       VALUES (?, ?)
                       ON CONFLICT(workspace_id) DO UPDATE SET run_id=excluded.run_id""",
                    (get_workspace_id(), run_id),
                )

    def get_current(self) -> CurrentSchedule | None:
        with self._connection() as connection:
            row = connection.execute(
                """SELECT runs.schedule_json FROM current_schedules current
                   JOIN schedule_runs runs ON runs.id = current.run_id
                   WHERE current.workspace_id = ?""",
                 (get_workspace_id(),),
            ).fetchone()
        return CurrentSchedule.model_validate_json(row["schedule_json"]) if row else None

    def list_runs(self) -> list[dict[str, str]]:
        """Small internal read used by schedule lifecycle tests."""
        with self._connection() as connection:
            rows = connection.execute(
                """SELECT id, generated_at, status, input_hash FROM schedule_runs
                   WHERE workspace_id = ? ORDER BY generated_at, id""",
                (get_workspace_id(),),
            ).fetchall()
        return [dict(row) for row in rows]

    def publish_current(
        self,
        schedule_id: str,
        published_by_user_id: str | None,
        published_by_name: str,
    ) -> SchedulePublishResponse:
        """Publish the requested current run atomically and idempotently."""
        workspace_id = get_workspace_id()
        now = datetime.now(timezone.utc).isoformat()
        with self._connection() as connection:
            connection.execute("BEGIN IMMEDIATE")
            lock_clause = " FOR UPDATE" if connection.is_postgres else ""
            current = connection.execute(
                f"""SELECT runs.id, runs.status, runs.schedule_json
                   FROM current_schedules current
                   JOIN schedule_runs runs ON runs.id = current.run_id
                   WHERE current.workspace_id = ?{lock_clause}""",
                (workspace_id,),
            ).fetchone()
            if current is None:
                raise ResourceConflict("There is no generated schedule to publish.")
            if current["id"] != schedule_id:
                raise ResourceConflict("Only the current generated schedule can be published.")
            if current["status"] != "optimal" or not current["schedule_json"]:
                raise ResourceConflict("Only a valid optimal schedule can be published.")

            existing = connection.execute(
                """SELECT versions.*, current.version_id AS current_version_id,
                          runs.schedule_json
                   FROM schedule_versions versions
                   LEFT JOIN current_published_schedules current
                     ON current.workspace_id = versions.workspace_id
                    AND current.version_id = versions.id
                   JOIN schedule_runs runs ON runs.id = versions.schedule_run_id
                   WHERE versions.workspace_id = ? AND versions.schedule_run_id = ?""",
                (workspace_id, schedule_id),
            ).fetchone()
            if existing is not None:
                publication = self._publication_from_row(existing, current["schedule_json"])
                return SchedulePublishResponse(publication=publication, already_published=True)

            next_version = connection.execute(
                "SELECT COALESCE(MAX(version_number), 0) + 1 AS next_version FROM schedule_versions WHERE workspace_id = ?",
                (workspace_id,),
            ).fetchone()["next_version"]
            version_id = f"schedule_version_{uuid4().hex[:16]}"
            connection.execute(
                """INSERT INTO schedule_versions
                   (id, workspace_id, version_number, schedule_run_id, published_at,
                    published_by_user_id, published_by_name)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (version_id, workspace_id, int(next_version), schedule_id, now,
                 published_by_user_id, published_by_name),
            )
            connection.execute(
                """INSERT INTO current_published_schedules (workspace_id, version_id)
                   VALUES (?, ?)
                   ON CONFLICT(workspace_id) DO UPDATE SET version_id=excluded.version_id""",
                (workspace_id, version_id),
            )
            row = connection.execute(
                """SELECT versions.*, current.version_id AS current_version_id,
                          runs.schedule_json
                   FROM schedule_versions versions
                   JOIN current_published_schedules current
                     ON current.workspace_id = versions.workspace_id
                    AND current.version_id = versions.id
                   JOIN schedule_runs runs ON runs.id = versions.schedule_run_id
                   WHERE versions.id = ?""",
                (version_id,),
            ).fetchone()
        if row is None:
            raise ResourceNotFound("Published schedule could not be loaded.")
        return SchedulePublishResponse(
            publication=self._publication_from_row(row, row["schedule_json"]),
            already_published=False,
        )

    def get_published(self) -> SchedulePublicationEnvelope:
        workspace_id = get_workspace_id()
        with self._connection() as connection:
            row = connection.execute(
                """SELECT versions.*, current.version_id AS current_version_id,
                          runs.schedule_json
                   FROM current_published_schedules current
                   JOIN schedule_versions versions
                     ON versions.id = current.version_id
                   JOIN schedule_runs runs
                     ON runs.id = versions.schedule_run_id
                   WHERE current.workspace_id = ?""",
                (workspace_id,),
            ).fetchone()
        if row is None:
            return SchedulePublicationEnvelope(has_published=False, publication=None)
        return SchedulePublicationEnvelope(
            has_published=True,
            publication=self._publication_from_row(row, row["schedule_json"]),
        )

    def list_versions(self) -> list[ScheduleVersionSummary]:
        workspace_id = get_workspace_id()
        with self._connection() as connection:
            rows = connection.execute(
                """SELECT versions.*, current.version_id AS current_version_id
                   FROM schedule_versions versions
                   LEFT JOIN current_published_schedules current
                     ON current.workspace_id = versions.workspace_id
                    AND current.version_id = versions.id
                   WHERE versions.workspace_id = ?
                   ORDER BY versions.version_number DESC""",
                (workspace_id,),
            ).fetchall()
        return [self._version_summary(row) for row in rows]

    def get_version(self, version_number: int) -> SchedulePublication:
        workspace_id = get_workspace_id()
        with self._connection() as connection:
            row = connection.execute(
                """SELECT versions.*, current.version_id AS current_version_id,
                          runs.schedule_json
                   FROM schedule_versions versions
                   LEFT JOIN current_published_schedules current
                     ON current.workspace_id = versions.workspace_id
                    AND current.version_id = versions.id
                   JOIN schedule_runs runs ON runs.id = versions.schedule_run_id
                   WHERE versions.workspace_id = ? AND versions.version_number = ?""",
                (workspace_id, version_number),
            ).fetchone()
        if row is None:
            raise ResourceNotFound("Published schedule version not found.")
        return self._publication_from_row(row, row["schedule_json"])

    @staticmethod
    def _version_summary(row: sqlite3.Row) -> ScheduleVersionSummary:
        return ScheduleVersionSummary(
            id=row["id"],
            version=row["version_number"],
            schedule_id=row["schedule_run_id"],
            published_at=row["published_at"],
            published_by_user_id=row["published_by_user_id"],
            published_by_name=row["published_by_name"],
            is_current=row["current_version_id"] == row["id"],
        )

    @classmethod
    def _publication_from_row(cls, row: sqlite3.Row, schedule_json: str) -> SchedulePublication:
        return SchedulePublication(
            version=cls._version_summary(row),
            schedule=CurrentSchedule.model_validate_json(schedule_json),
        )
