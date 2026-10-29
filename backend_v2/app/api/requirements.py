"""Per-shift staffing requirement endpoints."""

from fastapi import APIRouter, Depends, Request, Response, status

from app.core.auth import require_roles
from app.models.domain import (
    StaffingRequirement,
    StaffingRequirementCreate,
    StaffingRequirementUpdate,
)
from app.services.domain_service import DomainService

router = APIRouter(
    prefix="/api/v1/requirements",
    tags=["staffing requirements"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> DomainService:
    return DomainService(request.app.state.domain_repository)


@router.get("", response_model=list[StaffingRequirement])
def list_requirements(request: Request) -> list[StaffingRequirement]:
    return _service(request).list_requirements()


@router.post("", response_model=StaffingRequirement, status_code=status.HTTP_201_CREATED)
def create_requirement(
    payload: StaffingRequirementCreate, request: Request
) -> StaffingRequirement:
    item = _service(request).create_requirement(payload)
    request.app.state.compliance_repository.record("requirement.created", "staffing_requirement", item.id)
    return item


@router.get("/{requirement_id}", response_model=StaffingRequirement)
def get_requirement(requirement_id: str, request: Request) -> StaffingRequirement:
    return _service(request).get_requirement(requirement_id)


@router.patch("/{requirement_id}", response_model=StaffingRequirement)
def update_requirement(
    requirement_id: str, payload: StaffingRequirementUpdate, request: Request
) -> StaffingRequirement:
    item = _service(request).update_requirement(requirement_id, payload)
    request.app.state.compliance_repository.record("requirement.updated", "staffing_requirement", item.id)
    return item


@router.delete("/{requirement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_requirement(requirement_id: str, request: Request) -> Response:
    _service(request).delete_requirement(requirement_id)
    request.app.state.compliance_repository.record("requirement.deleted", "staffing_requirement", requirement_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
