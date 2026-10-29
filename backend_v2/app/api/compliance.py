"""Audit and privacy operations for the current workspace."""

from __future__ import annotations

import json
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from fastapi.responses import JSONResponse

from app.core.auth import require_roles
from app.core.context import RequestContext
from app.data.domain_repository import DomainRepository
from app.models.compliance import (
    AuditEvent,
    RetentionPolicy,
    RetentionPolicyUpdate,
    RetentionPurgeRequest,
    RetentionPurgeResult,
)
from app.models.domain import Employee

router = APIRouter(prefix="/api/v1", tags=["privacy and audit"])


@router.get("/activity", response_model=list[AuditEvent])
def list_activity(
    request: Request,
    limit: int = 50,
    _: Annotated[RequestContext, Depends(require_roles("owner", "manager"))] = None,
) -> list[AuditEvent]:
    return request.app.state.compliance_repository.list_events(limit)


@router.get("/privacy/export")
def export_workspace(
    request: Request,
    _: Annotated[RequestContext, Depends(require_roles("owner"))] = None,
) -> Response:
    payload = request.app.state.compliance_repository.export_workspace()
    return JSONResponse(
        content=payload,
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": "attachment; filename=optishift-workspace-export.json",
        },
    )


@router.post("/privacy/employees/{employee_id}/anonymize", response_model=Employee)
def anonymize_employee(
    employee_id: str,
    request: Request,
    _: Annotated[RequestContext, Depends(require_roles("owner", "manager"))] = None,
) -> Employee:
    repository = request.app.state.compliance_repository
    repository.anonymize_employee(employee_id)
    repository.record(
        "employee.anonymized",
        "employee",
        employee_id,
        {"personal_data_removed": True},
    )
    employee = DomainRepository(request.app.state.settings.database_target).get_employee(employee_id)
    if employee is None:
        raise RuntimeError("Anonymized employee could not be reloaded")
    return employee


@router.get("/retention", response_model=RetentionPolicy)
def get_retention(
    request: Request,
    _: Annotated[RequestContext, Depends(require_roles("owner", "manager"))] = None,
) -> RetentionPolicy:
    return request.app.state.compliance_repository.get_policy()


@router.put("/retention", response_model=RetentionPolicy)
def update_retention(
    payload: RetentionPolicyUpdate,
    request: Request,
    _: Annotated[RequestContext, Depends(require_roles("owner"))] = None,
) -> RetentionPolicy:
    policy = request.app.state.compliance_repository.update_policy(payload)
    request.app.state.compliance_repository.record(
        "retention.updated", "retention_policy", policy.workspace_id,
        {"audit_event_days": policy.audit_event_days, "schedule_run_days": policy.schedule_run_days, "leave_request_days": policy.leave_request_days},
    )
    return policy


@router.post("/retention/purge", response_model=RetentionPurgeResult)
def purge_retention(
    payload: RetentionPurgeRequest,
    request: Request,
    _: Annotated[RequestContext, Depends(require_roles("owner"))] = None,
) -> RetentionPurgeResult:
    result = request.app.state.compliance_repository.purge(payload.dry_run)
    if not payload.dry_run:
        request.app.state.compliance_repository.record(
            "retention.purged", "retention_policy", None,
            {"audit_events": result.audit_events, "schedule_runs": result.schedule_runs, "leave_requests": result.leave_requests},
        )
    return result
