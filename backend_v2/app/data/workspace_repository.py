"""SQLite persistence for the initial workspace profile."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator
from uuid import uuid4

from app.core.context import DEFAULT_WORKSPACE_ID, get_workspace_id
from app.data.database import DatabaseConnection, DatabaseTarget, connection as open_connection
from app.models.auth import Membership, WorkspaceMembershipOption
from app.models.domain import SchedulingRules
from app.models.workspace import Workspace, WorkspaceCreate, WorkspaceUpdate


class WorkspaceRepository:
    """Owns workspace schema initialization and profile persistence."""

    WORKSPACE_ID = DEFAULT_WORKSPACE_ID
    _UPDATE_FIELDS = {"name", "location", "timezone", "currency"}

    def __init__(
        self,
        database_path: DatabaseTarget,
        *,
        default_name: str,
        default_location: str,
        default_timezone: str,
        default_currency: str,
    ) -> None:
        self.database_path = database_path
        self.default_values = (
            default_name,
            default_location,
            default_timezone,
            default_currency,
        )

    @contextmanager
    def _connection(self) -> Iterator[DatabaseConnection]:
        with open_connection(self.database_path) as connection:
            yield connection

    def initialize(self) -> None:
        now = datetime.now(timezone.utc).isoformat()
        with self._connection() as connection:
            if not connection.is_postgres:
                connection.execute(
                    """
                    CREATE TABLE IF NOT EXISTS workspaces (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
                        location TEXT NOT NULL CHECK(length(location) <= 160),
                        timezone TEXT NOT NULL CHECK(length(timezone) BETWEEN 1 AND 80),
                        currency TEXT NOT NULL CHECK(length(currency) = 3),
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL
                    )
                    """
                )
            connection.execute(
                """
                INSERT INTO workspaces
                    (id, name, location, timezone, currency, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO NOTHING
                """,
                (self.WORKSPACE_ID, *self.default_values, now, now),
            )

    def get(self) -> Workspace:
        return self.get_for_workspace(get_workspace_id())

    def get_for_workspace(self, workspace_id: str) -> Workspace:
        with self._connection() as connection:
            row = connection.execute(
                "SELECT * FROM workspaces WHERE id = ?", (workspace_id,)
            ).fetchone()
        if row is None:
            raise RuntimeError("Workspace database has not been initialized")
        return Workspace.model_validate(dict(row))

    def update(self, update: WorkspaceUpdate, workspace_id: str | None = None) -> Workspace:
        values = update.model_dump(exclude_unset=True, exclude_none=True)
        if not values:
            return self.get()
        if not values.keys() <= self._UPDATE_FIELDS:
            raise ValueError("Unsupported workspace fields")

        values["updated_at"] = datetime.now(timezone.utc).isoformat()
        assignments = ", ".join(f"{field} = ?" for field in values)
        parameters = (*values.values(), workspace_id or get_workspace_id())
        with self._connection() as connection:
            connection.execute(
                f"UPDATE workspaces SET {assignments} WHERE id = ?", parameters
            )
        return self.get()

    def create_workspace(self, payload: WorkspaceCreate, owner_user_id: str) -> WorkspaceMembershipOption:
        """Provision a workspace and all of its required records atomically."""
        workspace_id = f"workspace_{uuid4().hex[:16]}"
        membership_id = f"membership_{uuid4().hex[:16]}"
        now = datetime.now(timezone.utc)
        _, location, timezone_name, currency = self.default_values
        workspace = Workspace(
            id=workspace_id,
            name=payload.name,
            location=payload.location if payload.location is not None else location,
            timezone=payload.timezone if payload.timezone is not None else timezone_name,
            currency=payload.currency if payload.currency is not None else currency,
            created_at=now,
            updated_at=now,
        )
        membership = Membership(
            id=membership_id,
            workspace_id=workspace_id,
            user_id=owner_user_id,
            role="owner",
            status="active",
            created_at=now,
            updated_at=now,
        )
        default_rules = SchedulingRules()
        with self._connection() as connection:
            connection.execute(
                """INSERT INTO workspaces
                   (id, name, location, timezone, currency, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    workspace.id,
                    workspace.name,
                    workspace.location,
                    workspace.timezone,
                    workspace.currency,
                    now.isoformat(),
                    now.isoformat(),
                ),
            )
            connection.execute(
                """INSERT INTO scheduling_rules
                   (workspace_id, default_max_weekly_hours, max_hours_per_day,
                    minimum_rest_hours, max_shifts_per_day, allow_overtime,
                    rotate_weekends, honor_preferences, weights_json)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    workspace_id,
                    default_rules.default_max_weekly_hours,
                    default_rules.max_hours_per_day,
                    default_rules.minimum_rest_hours,
                    default_rules.max_shifts_per_day,
                    int(default_rules.allow_overtime),
                    int(default_rules.rotate_weekends),
                    int(default_rules.honor_preferences),
                    json.dumps(default_rules.weights.model_dump()),
                ),
            )
            connection.execute(
                """INSERT INTO retention_policies
                   (workspace_id, audit_event_days, schedule_run_days,
                    leave_request_days, updated_at)
                   VALUES (?, 365, 365, 730, ?)""",
                (workspace_id, now.isoformat()),
            )
            connection.execute(
                """INSERT INTO workspace_memberships
                   (id, workspace_id, user_id, role, status, created_at, updated_at)
                   VALUES (?, ?, ?, 'owner', 'active', ?, ?)""",
                (membership.id, workspace_id, owner_user_id, now.isoformat(), now.isoformat()),
            )
            connection.execute(
                """INSERT INTO audit_events
                   (id, workspace_id, occurred_at, actor_type, actor_id, action,
                    resource_type, resource_id, request_id, metadata_json)
                   VALUES (?, ?, ?, 'user', ?, 'workspace.created',
                           'workspace', ?, NULL, '{}')""",
                (
                    f"event_{uuid4().hex[:16]}",
                    workspace_id,
                    now.isoformat(),
                    owner_user_id,
                    workspace_id,
                ),
            )
        return WorkspaceMembershipOption(membership=membership, workspace=workspace)
