"""Safe Scheduling Co-pilot intake and confirmation routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, status

from app.core.auth import require_roles
from app.core.context import RequestContext
from app.models.copilot import (
    CopilotInterpretRequest,
    CopilotInterpretation,
    TemporarySchedulingDirective,
    TemporarySchedulingDirectiveCreate,
    EmployeeImportConfirmRequest,
    EmployeeImportPreview,
    EmployeeImportPreviewRequest,
    EmployeeImportResponse,
)
from app.services.domain_service import DomainService
from app.services.copilot_service import CopilotService


router = APIRouter(
    prefix="/api/v1/copilot",
    tags=["scheduling co-pilot"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> CopilotService:
    return CopilotService(request.app.state.directive_repository)


@router.post("/employees/import/preview", response_model=EmployeeImportPreview)
def preview_employee_import(
    payload: EmployeeImportPreviewRequest,
    request: Request,
) -> EmployeeImportPreview:
    return _service(request).preview_employee_import(payload)


@router.post("/employees/import/confirm", response_model=EmployeeImportResponse)
def confirm_employee_import(
    payload: EmployeeImportConfirmRequest,
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("owner", "manager"))],
) -> EmployeeImportResponse:
    result = _service(request).confirm_employee_import(
        payload, DomainService(request.app.state.domain_repository)
    )
    request.app.state.compliance_repository.record(
        "copilot.employee_import_confirmed",
        "employee_import",
        None,
        {"count": result.count, "source_name": result.source_name},
    )
    return result


@router.post("/interpret", response_model=CopilotInterpretation)
def interpret(
    payload: CopilotInterpretRequest,
    request: Request,
) -> CopilotInterpretation:
    return _service(request).interpret(payload.text)


@router.get("/directives", response_model=list[TemporarySchedulingDirective])
def list_directives(request: Request) -> list[TemporarySchedulingDirective]:
    return request.app.state.directive_repository.list()


@router.post(
    "/directives",
    response_model=TemporarySchedulingDirective,
    status_code=status.HTTP_201_CREATED,
)
def confirm_directive(
    payload: TemporarySchedulingDirectiveCreate,
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("owner", "manager"))],
) -> TemporarySchedulingDirective:
    actor = getattr(request.state, "auth_user", None)
    created_by_name = actor.display_name if actor is not None else "Local development"
    directive = _service(request).confirm(payload, context.user_id, created_by_name)
    request.app.state.compliance_repository.record(
        "copilot.directive_confirmed",
        "temporary_scheduling_directive",
        directive.id,
        {
            "directive_type": directive.directive_type,
            "start_date": directive.start_date.isoformat(),
            "end_date": directive.end_date.isoformat(),
        },
    )
    return directive


@router.delete("/directives/{directive_id}", response_model=TemporarySchedulingDirective)
def revoke_directive(directive_id: str, request: Request) -> TemporarySchedulingDirective:
    directive = request.app.state.directive_repository.revoke(directive_id)
    request.app.state.compliance_repository.record(
        "copilot.directive_revoked",
        "temporary_scheduling_directive",
        directive.id,
    )
    return directive
