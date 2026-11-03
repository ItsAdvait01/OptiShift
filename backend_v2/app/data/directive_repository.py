"""Persistence for confirmed, temporary scheduling directives."""

from __future__ import annotations

import json
from contextlib import contextmanager
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Iterator
from uuid import uuid4

from app.core.context import get_workspace_id
from app.core.errors import ResourceNotFound
from app.data.database import DatabaseConnection, DatabaseTarget, connection as open_connection
from app.models.copilot import (
    TemporarySchedulingDirective,
    TemporarySchedulingDirectiveCreate,
)


class DirectiveRepository:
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
            connection.execute(
                """CREATE TABLE IF NOT EXISTS temporary_scheduling_directives (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    source_text TEXT NOT NULL,
                    directive_type TEXT NOT NULL CHECK(directive_type IN (
                        'allow_overtime', 'max_hours_per_day',
                        'minimum_rest_hours', 'max_shifts_per_day'
                    )),
                    value_json TEXT NOT NULL,
                    start_date TEXT NOT NULL,
                    end_date TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('active', 'revoked')),
                    created_at TEXT NOT NULL,
                    created_by_user_id TEXT,
                    created_by_name TEXT NOT NULL,
                    revoked_at TEXT
                )"""
            )
            connection.execute(
                """CREATE INDEX IF NOT EXISTS idx_directives_workspace_scope
                   ON temporary_scheduling_directives(
                     workspace_id, status, start_date, end_date, created_at
                   )"""
            )

    def create(
        self,
        payload: TemporarySchedulingDirectiveCreate,
        created_by_user_id: str | None,
        created_by_name: str,
    ) -> TemporarySchedulingDirective:
        directive = TemporarySchedulingDirective(
            id=f"directive_{uuid4().hex[:16]}",
            source_text=payload.source_text.strip(),
            directive_type=payload.directive.directive_type,
            value=payload.directive.value,
            start_date=payload.directive.start_date,
            end_date=payload.directive.end_date,
            summary=payload.directive.summary,
            status="active",
            created_at=datetime.now(timezone.utc),
            created_by_user_id=created_by_user_id,
            created_by_name=created_by_name,
        )
        with self._connection() as connection:
            connection.execute(
                """INSERT INTO temporary_scheduling_directives
                   (id, workspace_id, source_text, directive_type, value_json,
                    start_date, end_date, summary, status, created_at,
                    created_by_user_id, created_by_name, revoked_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)""",
                (
                    directive.id,
                    get_workspace_id(),
                    directive.source_text,
                    directive.directive_type,
                    json.dumps(directive.value),
                    directive.start_date.isoformat(),
                    directive.end_date.isoformat(),
                    directive.summary,
                    directive.status,
                    directive.created_at.isoformat(),
                    directive.created_by_user_id,
                    directive.created_by_name,
                ),
            )
        return directive

    def list(self, include_revoked: bool = False) -> list[TemporarySchedulingDirective]:
        with self._connection() as connection:
            query = "SELECT * FROM temporary_scheduling_directives WHERE workspace_id = ?"
            parameters: tuple[object, ...] = (get_workspace_id(),)
            if not include_revoked:
                query += " AND status = 'active'"
            query += " ORDER BY start_date DESC, created_at DESC, id DESC"
            rows = connection.execute(query, parameters).fetchall()
        return [self._model(row) for row in rows]

    def active_covering(self, start_date: date, end_date: date) -> list[TemporarySchedulingDirective]:
        with self._connection() as connection:
            rows = connection.execute(
                """SELECT * FROM temporary_scheduling_directives
                   WHERE workspace_id = ? AND status = 'active'
                     AND start_date <= ? AND end_date >= ?
                   ORDER BY created_at DESC, id DESC""",
                (get_workspace_id(), start_date.isoformat(), end_date.isoformat()),
            ).fetchall()
        return [self._model(row) for row in rows]

    def revoke(self, directive_id: str) -> TemporarySchedulingDirective:
        now = datetime.now(timezone.utc).isoformat()
        with self._connection() as connection:
            cursor = connection.execute(
                """UPDATE temporary_scheduling_directives
                   SET status = 'revoked', revoked_at = ?
                   WHERE id = ? AND workspace_id = ? AND status = 'active'""",
                (now, directive_id, get_workspace_id()),
            )
            if cursor.rowcount == 0:
                raise ResourceNotFound("Temporary scheduling directive not found or already revoked.")
        with self._connection() as connection:
            row = connection.execute(
                """SELECT * FROM temporary_scheduling_directives
                   WHERE id = ? AND workspace_id = ?""",
                (directive_id, get_workspace_id()),
            ).fetchone()
        if row is None:
            raise ResourceNotFound("Temporary scheduling directive not found.")
        return self._model(row)

    @staticmethod
    def _model(row) -> TemporarySchedulingDirective:
        return TemporarySchedulingDirective(
            id=row["id"],
            source_text=row["source_text"],
            directive_type=row["directive_type"],
            value=json.loads(row["value_json"]),
            start_date=row["start_date"],
            end_date=row["end_date"],
            summary=row["summary"],
            status=row["status"],
            created_at=row["created_at"],
            created_by_user_id=row["created_by_user_id"],
            created_by_name=row["created_by_name"],
            revoked_at=row["revoked_at"],
        )
