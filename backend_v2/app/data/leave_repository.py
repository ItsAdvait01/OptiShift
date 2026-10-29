"""Workspace-scoped SQLite persistence for leave requests."""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from app.core.context import DEFAULT_WORKSPACE_ID, get_workspace_id
from app.core.errors import ResourceConflict
from app.data.database import DatabaseConnection, DatabaseTarget, connection as open_connection
from app.models.leave import LeaveActor, LeaveRequest, LeaveRequestCreate


class LeaveRepository:
    WORKSPACE_ID = DEFAULT_WORKSPACE_ID

    def __init__(self, database_path: DatabaseTarget) -> None:
        self.database_path = database_path

    @contextmanager
    def _connection(self):
        with open_connection(self.database_path) as connection:
            yield connection

    def initialize(self) -> None:
        with self._connection() as connection:
            if connection.is_postgres:
                return
            connection.execute("""CREATE TABLE IF NOT EXISTS leave_requests (
                id TEXT PRIMARY KEY,
                workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
                start_date TEXT NOT NULL,
                end_date TEXT NOT NULL,
                period TEXT NOT NULL CHECK(period IN ('full_day', 'morning', 'evening')),
                category TEXT NOT NULL CHECK(category IN ('personal', 'sick', 'vacation', 'family', 'education', 'other')),
                reason TEXT NOT NULL,
                status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected')),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                decision_note TEXT,
                submitted_by_user_id TEXT,
                submitted_by_name TEXT,
                submitted_by_role TEXT
            )""")
            self._ensure_column(connection, "submitted_by_user_id", "TEXT")
            self._ensure_column(connection, "submitted_by_name", "TEXT")
            self._ensure_column(connection, "submitted_by_role", "TEXT")
            connection.execute("CREATE INDEX IF NOT EXISTS idx_leave_workspace_dates ON leave_requests(workspace_id, start_date, end_date)")

    def list(self) -> list[LeaveRequest]:
        with self._connection() as connection:
            connection.row_factory = sqlite3.Row
            rows = connection.execute(
                "SELECT * FROM leave_requests WHERE workspace_id=? ORDER BY start_date, created_at",
                (get_workspace_id(),),
            ).fetchall()
        return [_leave_model(row) for row in rows]

    def get(self, leave_id: str) -> LeaveRequest | None:
        with self._connection() as connection:
            connection.row_factory = sqlite3.Row
            row = connection.execute(
                "SELECT * FROM leave_requests WHERE id=? AND workspace_id=?",
                (leave_id, get_workspace_id()),
            ).fetchone()
        return _leave_model(row) if row else None

    def list_for_employee(self, employee_id: str) -> list[LeaveRequest]:
        with self._connection() as connection:
            connection.row_factory = sqlite3.Row
            rows = connection.execute(
                """SELECT * FROM leave_requests
                   WHERE workspace_id = ? AND employee_id = ?
                   ORDER BY start_date, created_at""",
                (get_workspace_id(), employee_id),
            ).fetchall()
        return [_leave_model(row) for row in rows]

    def create(self, payload: LeaveRequestCreate, submitted_by: LeaveActor | None = None) -> LeaveRequest:
        now = datetime.now(timezone.utc).isoformat()
        leave_id = f"leave_{uuid4().hex[:16]}"
        with self._connection() as connection:
            connection.execute("""INSERT INTO leave_requests
                (id, workspace_id, employee_id, start_date, end_date, period, category,
                 reason, status, created_at, updated_at, decision_note,
                 submitted_by_user_id, submitted_by_name, submitted_by_role)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, NULL, ?, ?, ?)""",
                (leave_id, get_workspace_id(), payload.employee_id, payload.start_date.isoformat(),
                  payload.end_date.isoformat(), payload.period, payload.category, payload.reason,
                  now, now, submitted_by.user_id if submitted_by else None,
                  submitted_by.name if submitted_by else None,
                  submitted_by.role if submitted_by else None))
        return self.get(leave_id)

    def transition(self, leave_id: str, target: str, note: str | None) -> LeaveRequest | None:
        now = datetime.now(timezone.utc).isoformat()
        with self._connection() as connection:
            cursor = connection.execute("""UPDATE leave_requests SET status=?, updated_at=?, decision_note=?
                WHERE id=? AND workspace_id=? AND status='pending'""",
                (target, now, note, leave_id, get_workspace_id()))
        if cursor.rowcount == 0:
            existing = self.get(leave_id)
            if existing is None:
                return None
            raise ResourceConflict("Only a pending leave request can be decided.")
        return self.get(leave_id)

    def approved_between(self, start_date, end_date) -> list[LeaveRequest]:
        with self._connection() as connection:
            connection.row_factory = sqlite3.Row
            rows = connection.execute("""SELECT * FROM leave_requests
                WHERE workspace_id=? AND status='approved' AND start_date<=? AND end_date>=?
                ORDER BY start_date, id""",
                (get_workspace_id(), end_date.isoformat(), start_date.isoformat())).fetchall()
        return [_leave_model(row) for row in rows]

    @staticmethod
    def _ensure_column(connection: DatabaseConnection, name: str, definition: str) -> None:
        columns = connection.table_columns("leave_requests")
        if name not in columns:
            connection.execute(f"ALTER TABLE leave_requests ADD COLUMN {name} {definition}")


def _leave_model(row: sqlite3.Row) -> LeaveRequest:
    values = dict(row)
    values.pop("workspace_id", None)
    actor_name = values.pop("submitted_by_name", None)
    actor_user_id = values.pop("submitted_by_user_id", None)
    actor_role = values.pop("submitted_by_role", None)
    values["submitted_by"] = (
        LeaveActor(user_id=actor_user_id, name=actor_name, role=actor_role)
        if actor_name and actor_role
        else None
    )
    return LeaveRequest.model_validate(values)
