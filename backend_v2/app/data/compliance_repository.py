"""SQLite audit, export, anonymization, and retention operations."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterator
from uuid import uuid4

from app.core.context import get_request_context, get_workspace_id
from app.data.database import DatabaseConnection, DatabaseTarget, connection as open_connection
from app.core.errors import ResourceNotFound
from app.models.compliance import (
    AuditEvent,
    RetentionPolicy,
    RetentionPolicyUpdate,
    RetentionPurgeResult,
)


class ComplianceRepository:
    """Owns workspace-scoped compliance records and privacy operations."""

    def __init__(self, database_path: DatabaseTarget) -> None:
        self.database_path = database_path

    @contextmanager
    def _connection(self) -> Iterator[DatabaseConnection]:
        with open_connection(self.database_path) as connection:
            yield connection

    def initialize(self) -> None:
        with self._connection() as connection:
            if not connection.is_postgres:
                connection.executescript(
                    """
                CREATE TABLE IF NOT EXISTS audit_events (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    occurred_at TEXT NOT NULL,
                    actor_type TEXT NOT NULL,
                    actor_id TEXT,
                    action TEXT NOT NULL,
                    resource_type TEXT NOT NULL,
                    resource_id TEXT,
                    request_id TEXT,
                    metadata_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_audit_workspace_time
                    ON audit_events(workspace_id, occurred_at DESC, id DESC);
                CREATE TABLE IF NOT EXISTS retention_policies (
                    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
                    audit_event_days INTEGER NOT NULL CHECK(audit_event_days > 0),
                    schedule_run_days INTEGER NOT NULL CHECK(schedule_run_days > 0),
                    leave_request_days INTEGER NOT NULL CHECK(leave_request_days > 0),
                    updated_at TEXT NOT NULL
                );
                    """
                )
            workspace_id = get_workspace_id()
            connection.execute(
                """INSERT INTO retention_policies
                   (workspace_id, audit_event_days, schedule_run_days,
                    leave_request_days, updated_at)
                   VALUES (?, 365, 365, 730, ?)
                   ON CONFLICT(workspace_id) DO NOTHING""",
                (workspace_id, _now().isoformat()),
            )

    def record(
        self,
        action: str,
        resource_type: str,
        resource_id: str | None = None,
        metadata: dict[str, object] | None = None,
        *,
        actor_type: str | None = None,
        actor_id: str | None = None,
    ) -> AuditEvent:
        context = get_request_context()
        event = AuditEvent(
            id=f"event_{uuid4().hex[:16]}",
            workspace_id=get_workspace_id(),
            occurred_at=_now(),
            actor_type=actor_type or ("user" if context.authenticated else "local-development"),
            actor_id=actor_id if actor_id is not None else context.user_id,
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            request_id=None,
            metadata=metadata or {},
        )
        with self._connection() as connection:
            connection.execute(
                """INSERT INTO audit_events
                   (id, workspace_id, occurred_at, actor_type, actor_id, action,
                    resource_type, resource_id, request_id, metadata_json)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    event.id,
                    event.workspace_id,
                    event.occurred_at.isoformat(),
                    event.actor_type,
                    event.actor_id,
                    event.action,
                    event.resource_type,
                    event.resource_id,
                    event.request_id,
                    json.dumps(event.metadata, ensure_ascii=False),
                ),
            )
        return event

    def list_events(self, limit: int = 50) -> list[AuditEvent]:
        bounded_limit = max(1, min(limit, 100))
        with self._connection() as connection:
            rows = connection.execute(
                """SELECT * FROM audit_events WHERE workspace_id = ?
                   ORDER BY occurred_at DESC, id DESC LIMIT ?""",
                (get_workspace_id(), bounded_limit),
            ).fetchall()
        return [_event_model(row) for row in rows]

    def get_policy(self) -> RetentionPolicy:
        with self._connection() as connection:
            row = connection.execute(
                "SELECT * FROM retention_policies WHERE workspace_id = ?",
                (get_workspace_id(),),
            ).fetchone()
        if row is None:
            self.initialize()
            return self.get_policy()
        return _policy_model(row)

    def update_policy(self, payload: RetentionPolicyUpdate) -> RetentionPolicy:
        now = _now().isoformat()
        with self._connection() as connection:
            connection.execute(
                """UPDATE retention_policies SET audit_event_days=?,
                   schedule_run_days=?, leave_request_days=?, updated_at=?
                   WHERE workspace_id=?""",
                (payload.audit_event_days, payload.schedule_run_days,
                 payload.leave_request_days, now, get_workspace_id()),
            )
        return self.get_policy()

    def purge(self, dry_run: bool) -> RetentionPurgeResult:
        policy = self.get_policy()
        now = _now()
        cutoffs = {
            "audit": (now - timedelta(days=policy.audit_event_days)).isoformat(),
            "schedule": (now - timedelta(days=policy.schedule_run_days)).isoformat(),
            "leave": (now - timedelta(days=policy.leave_request_days)).isoformat(),
        }
        with self._connection() as connection:
            current = connection.execute(
                """SELECT run_id FROM current_schedules WHERE workspace_id = ?""",
                (get_workspace_id(),),
            ).fetchone()
            current_run_id = current["run_id"] if current else ""
            counts = {
                "audit_events": int(connection.execute(
                    """SELECT COUNT(*) AS count FROM audit_events
                       WHERE workspace_id=? AND occurred_at < ?""",
                    (get_workspace_id(), cutoffs["audit"]),
                ).fetchone()["count"]),
                "schedule_runs": int(connection.execute(
                """SELECT COUNT(*) AS count FROM schedule_runs
                       WHERE workspace_id=? AND generated_at < ? AND id != ?
                         AND id NOT IN (
                           SELECT schedule_run_id FROM schedule_versions
                           WHERE workspace_id = ?
                         )""",
                    (get_workspace_id(), cutoffs["schedule"], current_run_id, get_workspace_id()),
                ).fetchone()["count"]),
                "leave_requests": int(connection.execute(
                    """SELECT COUNT(*) AS count FROM leave_requests
                       WHERE workspace_id=? AND updated_at < ?""",
                    (get_workspace_id(), cutoffs["leave"]),
                ).fetchone()["count"]),
            }
            if not dry_run:
                connection.execute(
                    "DELETE FROM audit_events WHERE workspace_id=? AND occurred_at < ?",
                    (get_workspace_id(), cutoffs["audit"]),
                )
                connection.execute(
                    """DELETE FROM schedule_runs
                       WHERE workspace_id=? AND generated_at < ? AND id != ?
                         AND id NOT IN (
                           SELECT schedule_run_id FROM schedule_versions
                           WHERE workspace_id = ?
                         )""",
                    (get_workspace_id(), cutoffs["schedule"], current_run_id, get_workspace_id()),
                )
                connection.execute(
                    "DELETE FROM leave_requests WHERE workspace_id=? AND updated_at < ?",
                    (get_workspace_id(), cutoffs["leave"]),
                )
        return RetentionPurgeResult(dry_run=dry_run, **counts)

    def export_workspace(self) -> dict[str, object]:
        workspace_id = get_workspace_id()
        with self._connection() as connection:
            workspace = _rows(connection, "SELECT * FROM workspaces WHERE id = ?", (workspace_id,))
            employees = _rows(connection, "SELECT * FROM employees WHERE workspace_id = ?", (workspace_id,))
            templates = _rows(connection, "SELECT * FROM shift_templates WHERE workspace_id = ?", (workspace_id,))
            shifts = _rows(connection, "SELECT * FROM dated_shifts WHERE workspace_id = ?", (workspace_id,))
            requirements = _rows(connection, "SELECT * FROM staffing_requirements WHERE workspace_id = ?", (workspace_id,))
            tasks = _rows(connection, "SELECT * FROM tasks WHERE workspace_id = ?", (workspace_id,))
            rules = _rows(connection, "SELECT * FROM scheduling_rules WHERE workspace_id = ?", (workspace_id,))
            leave = _rows(connection, "SELECT * FROM leave_requests WHERE workspace_id = ?", (workspace_id,))
            runs = _rows(connection, "SELECT * FROM schedule_runs WHERE workspace_id = ?", (workspace_id,))
            current = _rows(
                connection,
                """SELECT current.* FROM current_schedules current
                   WHERE current.workspace_id = ?""",
                (workspace_id,),
            )
            schedule_versions = _rows(
                connection,
                "SELECT * FROM schedule_versions WHERE workspace_id = ?",
                (workspace_id,),
            )
            current_published = _rows(
                connection,
                "SELECT * FROM current_published_schedules WHERE workspace_id = ?",
                (workspace_id,),
            )
            comparisons = _rows(
                connection,
                "SELECT * FROM comparisons WHERE scope='workspace' AND owner_id = ?",
                (workspace_id,),
            )
            audit = _rows(connection, "SELECT * FROM audit_events WHERE workspace_id = ?", (workspace_id,))
            members = _rows(
                connection,
                """SELECT memberships.id, memberships.workspace_id, memberships.user_id,
                          memberships.role, memberships.status, memberships.created_at,
                          memberships.updated_at, users.email, users.display_name,
                          users.status AS user_status
                   FROM workspace_memberships memberships
                   JOIN users ON users.id = memberships.user_id
                   WHERE memberships.workspace_id = ?""",
                (workspace_id,),
            )
            invitations = _rows(
                connection,
                """SELECT id, workspace_id, email, role, invited_by_user_id,
                          expires_at, accepted_at, created_at
                   FROM invitations WHERE workspace_id = ?""",
                (workspace_id,),
            )
        return {
            "schema_version": 2,
            "exported_at": _now().isoformat(),
            "workspace_id": workspace_id,
            "workspace": workspace,
            "employees": employees,
            "shift_templates": templates,
            "shifts": shifts,
            "requirements": requirements,
            "tasks": tasks,
            "rules": rules,
            "leave_requests": leave,
            "schedule_runs": [_decode_json_columns(row, {"input_snapshot_json", "outcome_json", "schedule_json"}) for row in runs],
            "current_schedules": current,
            "schedule_versions": schedule_versions,
            "current_published_schedules": current_published,
            "comparisons": [_decode_json_columns(row, {"comparison_json"}) for row in comparisons],
            "audit_events": [_decode_json_columns(row, {"metadata_json"}) for row in audit],
            "members": members,
            "invitations": invitations,
        }

    def anonymize_employee(self, employee_id: str) -> None:
        workspace_id = get_workspace_id()
        replacement_name = f"Former employee {employee_id[-8:]}"
        with self._connection() as connection:
            employee = connection.execute(
                "SELECT id FROM employees WHERE id=? AND workspace_id=?",
                (employee_id, workspace_id),
            ).fetchone()
            if employee is None:
                raise ResourceNotFound("Employee not found")
            connection.execute(
                """UPDATE employees SET name=?, role='Former employee', skills_json='[]',
                   hourly_pay=0, availability_json='[]', status='inactive'
                   WHERE id=? AND workspace_id=?""",
                (replacement_name, employee_id, workspace_id),
            )
            connection.execute(
                """UPDATE leave_requests SET reason='', decision_note=NULL
                   WHERE employee_id=? AND workspace_id=?""",
                (employee_id, workspace_id),
            )
            connection.execute(
                """UPDATE tasks SET employee_id=NULL
                   WHERE employee_id=? AND workspace_id=?""",
                (employee_id, workspace_id),
            )
            for row in connection.execute(
                "SELECT id, input_snapshot_json, outcome_json, schedule_json FROM schedule_runs WHERE workspace_id=?",
                (workspace_id,),
            ).fetchall():
                connection.execute(
                    """UPDATE schedule_runs SET input_snapshot_json=?, outcome_json=?, schedule_json=?
                       WHERE id=?""",
                    (
                        json.dumps(_scrub_json(json.loads(row["input_snapshot_json"]), employee_id)),
                        json.dumps(_scrub_json(json.loads(row["outcome_json"]), employee_id)),
                        json.dumps(_scrub_json(json.loads(row["schedule_json"]), employee_id)) if row["schedule_json"] else None,
                        row["id"],
                    ),
                )
            for row in connection.execute(
                "SELECT scope, owner_id, comparison_json FROM comparisons WHERE scope='workspace' AND owner_id=?",
                (workspace_id,),
            ).fetchall():
                connection.execute(
                    "UPDATE comparisons SET comparison_json=? WHERE scope=? AND owner_id=?",
                    (json.dumps(_scrub_json(json.loads(row["comparison_json"]), employee_id)), row["scope"], row["owner_id"]),
                )


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _rows(connection: sqlite3.Connection, query: str, values: tuple[Any, ...]) -> list[dict[str, object]]:
    return [dict(row) for row in connection.execute(query, values).fetchall()]


def _decode_json_columns(row: dict[str, object], columns: set[str]) -> dict[str, object]:
    output = dict(row)
    for column in columns:
        if isinstance(output.get(column), str):
            try:
                output[column] = json.loads(output[column])
            except json.JSONDecodeError:
                pass
    return output


def _scrub_json(value: object, employee_id: str) -> object:
    if isinstance(value, list):
        return [_scrub_json(item, employee_id) for item in value]
    if not isinstance(value, dict):
        return value
    output = {key: _scrub_json(item, employee_id) for key, item in value.items()}
    if output.get("id") == employee_id and "name" in output:
        output.update({"name": f"Former employee {employee_id[-8:]}", "role": "Former employee",
                       "skills": [], "hourly_pay": 0, "availability": [], "status": "inactive"})
    if output.get("employee_id") == employee_id:
        if "reason" in output:
            output["reason"] = ""
        if "decision_note" in output:
            output["decision_note"] = None
    if output.get("employee_id") == employee_id and "employee_name" in output:
        output["employee_name"] = f"Former employee {employee_id[-8:]}"
    return output


def _event_model(row: sqlite3.Row) -> AuditEvent:
    return AuditEvent.model_validate(
        {
            "id": row["id"],
            "workspace_id": row["workspace_id"],
            "occurred_at": row["occurred_at"],
            "actor_type": row["actor_type"],
            "actor_id": row["actor_id"],
            "action": row["action"],
            "resource_type": row["resource_type"],
            "resource_id": row["resource_id"],
            "request_id": row["request_id"],
            "metadata": json.loads(row["metadata_json"]),
        }
    )


def _policy_model(row: sqlite3.Row) -> RetentionPolicy:
    return RetentionPolicy.model_validate(dict(row))
