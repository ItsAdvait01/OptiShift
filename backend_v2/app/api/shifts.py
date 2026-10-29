"""Dated shift-demand endpoints."""

from fastapi import APIRouter, Depends, Request, Response, status

from app.core.auth import require_roles
from app.models.domain import DatedShift, DatedShiftCreate, DatedShiftUpdate
from app.services.domain_service import DomainService

router = APIRouter(
    prefix="/api/v1/shifts",
    tags=["dated shifts"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> DomainService:
    return DomainService(request.app.state.domain_repository)


@router.get("", response_model=list[DatedShift])
def list_shifts(request: Request) -> list[DatedShift]:
    return _service(request).list_shifts()


@router.post("", response_model=DatedShift, status_code=status.HTTP_201_CREATED)
def create_shift(payload: DatedShiftCreate, request: Request) -> DatedShift:
    item = _service(request).create_shift(payload)
    request.app.state.compliance_repository.record("shift.created", "dated_shift", item.id)
    return item


@router.get("/{shift_id}", response_model=DatedShift)
def get_shift(shift_id: str, request: Request) -> DatedShift:
    return _service(request).get_shift(shift_id)


@router.patch("/{shift_id}", response_model=DatedShift)
def update_shift(
    shift_id: str, payload: DatedShiftUpdate, request: Request
) -> DatedShift:
    item = _service(request).update_shift(shift_id, payload)
    request.app.state.compliance_repository.record("shift.updated", "dated_shift", item.id)
    return item


@router.delete("/{shift_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shift(shift_id: str, request: Request) -> Response:
    _service(request).delete_shift(shift_id)
    request.app.state.compliance_repository.record("shift.deleted", "dated_shift", shift_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
