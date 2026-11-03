"""Thin leave request, decision, impact, and re-optimization routes."""

from fastapi import APIRouter, Depends, Request, status

from app.core.actor import leave_actor
from app.core.auth import require_roles
from app.data.domain_repository import DomainRepository
from app.data.leave_repository import LeaveRepository
from app.data.schedule_repository import ScheduleRepository
from app.models.leave import LeaveDecision, LeaveImpact, LeaveRequest, LeaveRequestCreate, ReoptimizationDiff
from app.services.leave_service import LeaveService

router = APIRouter(
    prefix="/api/v1",
    tags=["leave"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> LeaveService:
    return LeaveService(
        request.app.state.domain_repository,
        request.app.state.leave_repository,
        request.app.state.schedule_repository,
        request.app.state.directive_repository,
    )


@router.get("/leave", response_model=list[LeaveRequest])
def list_leave(request: Request) -> list[LeaveRequest]:
    return _service(request).list()


@router.post("/leave", response_model=LeaveRequest, status_code=status.HTTP_201_CREATED)
def create_leave(request: Request, payload: LeaveRequestCreate) -> LeaveRequest:
    leave = _service(request).create(payload, submitted_by=leave_actor(request))
    request.app.state.compliance_repository.record("leave.created", "leave_request", leave.id)
    return leave


@router.get("/leave/{leave_id}", response_model=LeaveRequest)
def get_leave(request: Request, leave_id: str) -> LeaveRequest:
    return _service(request).get(leave_id)


@router.get("/leave/{leave_id}/impact", response_model=LeaveImpact)
def get_leave_impact(request: Request, leave_id: str) -> LeaveImpact:
    return _service(request).impact(leave_id)


@router.post("/leave/{leave_id}/approve", response_model=LeaveRequest)
def approve_leave(request: Request, leave_id: str, decision: LeaveDecision = LeaveDecision()) -> LeaveRequest:
    leave = _service(request).decide(leave_id, decision, approved=True)
    request.app.state.compliance_repository.record("leave.approved", "leave_request", leave.id)
    return leave


@router.post("/leave/{leave_id}/reject", response_model=LeaveRequest)
def reject_leave(request: Request, leave_id: str, decision: LeaveDecision = LeaveDecision()) -> LeaveRequest:
    leave = _service(request).decide(leave_id, decision, approved=False)
    request.app.state.compliance_repository.record("leave.rejected", "leave_request", leave.id)
    return leave


@router.post("/reoptimize", response_model=ReoptimizationDiff)
def reoptimize(request: Request) -> ReoptimizationDiff:
    result = _service(request).reoptimize()
    request.app.state.compliance_repository.record(
        "schedule.reoptimized",
        "schedule",
        result.after_schedule_id or result.before_schedule_id,
        {"status": result.status, "stored_as_current": result.stored_as_current},
    )
    return result
