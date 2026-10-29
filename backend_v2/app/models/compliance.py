"""Audit, retention, and privacy-operation contracts."""

from __future__ import annotations

from datetime import datetime

from pydantic import Field

from app.models.domain import StrictModel


class AuditEvent(StrictModel):
    id: str
    workspace_id: str
    occurred_at: datetime
    actor_type: str
    actor_id: str | None
    action: str
    resource_type: str
    resource_id: str | None
    request_id: str | None
    metadata: dict[str, object]


class RetentionPolicy(StrictModel):
    workspace_id: str
    audit_event_days: int = Field(gt=0, le=3650)
    schedule_run_days: int = Field(gt=0, le=3650)
    leave_request_days: int = Field(gt=0, le=3650)
    updated_at: datetime


class RetentionPolicyUpdate(StrictModel):
    audit_event_days: int = Field(gt=0, le=3650)
    schedule_run_days: int = Field(gt=0, le=3650)
    leave_request_days: int = Field(gt=0, le=3650)


class RetentionPurgeRequest(StrictModel):
    dry_run: bool = True


class RetentionPurgeResult(StrictModel):
    dry_run: bool
    audit_events: int
    schedule_runs: int
    leave_requests: int
