"""Own-record-only employee self-service routes."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.core.actor import leave_actor
from app.core.auth import require_roles
from app.core.context import RequestContext
from app.models.domain import Employee, EmployeeUpdate
from app.models.leave import LeaveRequest, LeaveRequestCreate
from app.models.self_service import (
    EmployeeAvailabilityUpdate,
    EmployeeScheduleView,
    SelfLeaveRequestCreate,
)
from app.services.domain_service import DomainService
from app.services.leave_service import LeaveService
from app.services.schedule_service import ScheduleService

router = APIRouter(
    prefix="/api/v1/me",
    tags=["employee self-service"],
    dependencies=[Depends(require_roles("employee"))],
)


def _employee(request: Request, context: RequestContext) -> Employee:
    if not context.user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Login is required.")
    employee = request.app.state.domain_repository.get_employee_by_user(context.user_id)
    if employee is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account is not linked to an employee record.",
        )
    return employee


@router.get("/employee", response_model=Employee)
def get_own_employee(
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("employee"))],
) -> Employee:
    return _employee(request, context)


@router.patch("/employee/availability", response_model=Employee)
def update_own_availability(
    payload: EmployeeAvailabilityUpdate,
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("employee"))],
) -> Employee:
    employee = _employee(request, context)
    updated = DomainService(request.app.state.domain_repository).update_employee(
        employee.id,
        EmployeeUpdate(availability=payload.availability),
    )
    request.app.state.compliance_repository.record(
        "employee.availability_updated", "employee", updated.id
    )
    return updated


@router.get("/schedule", response_model=EmployeeScheduleView)
def get_own_schedule(
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("employee"))],
) -> EmployeeScheduleView:
    employee = _employee(request, context)
    service = ScheduleService(
        request.app.state.domain_repository,
        request.app.state.schedule_repository,
        request.app.state.leave_repository,
        request.app.state.directive_repository,
    )
    publication = service.get_published()
    if not publication.publication:
        return EmployeeScheduleView(
            has_schedule=False,
            is_stale=False,
            employee_id=employee.id,
            schedule_id=None,
            generated_at=None,
            assignments=[],
            shifts=[],
        )
    schedule = publication.publication.schedule
    assignments = [item for item in schedule.assignments if item.employee_id == employee.id]
    shift_ids = {item.shift_id for item in assignments}
    return EmployeeScheduleView(
        has_schedule=True,
        is_stale=False,
        employee_id=employee.id,
        schedule_id=schedule.id,
        generated_at=schedule.generated_at,
        assignments=assignments,
        shifts=[item for item in schedule.shifts if item.id in shift_ids],
        publication_version=publication.publication.version.version,
        published_at=publication.publication.version.published_at,
    )


@router.get("/leave", response_model=list[LeaveRequest])
def list_own_leave(
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("employee"))],
) -> list[LeaveRequest]:
    employee = _employee(request, context)
    return request.app.state.leave_repository.list_for_employee(employee.id)


@router.post("/leave", response_model=LeaveRequest, status_code=status.HTTP_201_CREATED)
def create_own_leave(
    payload: SelfLeaveRequestCreate,
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("employee"))],
) -> LeaveRequest:
    employee = _employee(request, context)
    leave = LeaveService(
        request.app.state.domain_repository,
        request.app.state.leave_repository,
        request.app.state.schedule_repository,
    ).create(
        LeaveRequestCreate(employee_id=employee.id, **payload.model_dump()),
        submitted_by=leave_actor(request),
    )
    request.app.state.compliance_repository.record("leave.created", "leave_request", leave.id)
    return leave
