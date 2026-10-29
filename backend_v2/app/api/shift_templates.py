"""Reusable shift-pattern endpoints."""

from fastapi import APIRouter, Depends, Request, status

from app.core.auth import require_roles
from app.models.domain import ShiftTemplate, ShiftTemplateCreate, ShiftTemplateUpdate
from app.services.domain_service import DomainService

router = APIRouter(
    prefix="/api/v1/shift-templates",
    tags=["shift templates"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> DomainService:
    return DomainService(request.app.state.domain_repository)


@router.get("", response_model=list[ShiftTemplate])
def list_shift_templates(request: Request) -> list[ShiftTemplate]:
    return _service(request).list_shift_templates()


@router.post("", response_model=ShiftTemplate, status_code=status.HTTP_201_CREATED)
def create_shift_template(
    payload: ShiftTemplateCreate, request: Request
) -> ShiftTemplate:
    item = _service(request).create_shift_template(payload)
    request.app.state.compliance_repository.record("shift_template.created", "shift_template", item.id)
    return item


@router.get("/{template_id}", response_model=ShiftTemplate)
def get_shift_template(template_id: str, request: Request) -> ShiftTemplate:
    return _service(request).get_shift_template(template_id)


@router.patch("/{template_id}", response_model=ShiftTemplate)
def update_shift_template(
    template_id: str, payload: ShiftTemplateUpdate, request: Request
) -> ShiftTemplate:
    item = _service(request).update_shift_template(template_id, payload)
    request.app.state.compliance_repository.record("shift_template.updated", "shift_template", item.id)
    return item


@router.delete("/{template_id}", response_model=ShiftTemplate)
def deactivate_shift_template(template_id: str, request: Request) -> ShiftTemplate:
    item = _service(request).deactivate_shift_template(template_id)
    request.app.state.compliance_repository.record("shift_template.deactivated", "shift_template", item.id)
    return item
