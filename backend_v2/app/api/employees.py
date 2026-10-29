"""Employee workspace endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status

from app.core.auth import require_roles
from app.core.context import RequestContext
from app.core.errors import InvalidReference, ResourceConflict, ResourceNotFound
from app.models.auth import EmployeeLinkRequest
from app.models.domain import Employee, EmployeeCreate, EmployeeUpdate
from app.services.domain_service import DomainService

router = APIRouter(
    prefix="/api/v1/employees",
    tags=["employees"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> DomainService:
    return DomainService(request.app.state.domain_repository)


@router.get("", response_model=list[Employee])
def list_employees(request: Request) -> list[Employee]:
    return _service(request).list_employees()


@router.post("", response_model=Employee, status_code=status.HTTP_201_CREATED)
def create_employee(payload: EmployeeCreate, request: Request) -> Employee:
    employee = _service(request).create_employee(payload)
    request.app.state.compliance_repository.record("employee.created", "employee", employee.id)
    return employee


@router.post("/{employee_id}/link", response_model=Employee)
def link_employee(
    employee_id: str,
    payload: EmployeeLinkRequest,
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("owner", "manager"))],
) -> Employee:
    membership = request.app.state.auth_repository.get_active_membership(
        context.workspace_id, payload.user_id
    )
    if membership is None or membership.role != "employee":
        raise InvalidReference("The user must be an active employee member of this workspace.")
    try:
        employee = request.app.state.domain_repository.link_employee_user(
            employee_id, payload.user_id
        )
    except ResourceConflict as error:
        raise ResourceConflict(str(error)) from error
    request.app.state.compliance_repository.record(
        "employee.account_linked", "employee", employee.id,
        {"linked_user_id": payload.user_id},
    )
    return employee


@router.delete("/{employee_id}/link", response_model=Employee)
def unlink_employee(
    employee_id: str,
    request: Request,
    _: Annotated[RequestContext, Depends(require_roles("owner", "manager"))],
) -> Employee:
    try:
        employee = request.app.state.domain_repository.unlink_employee_user(employee_id)
    except KeyError as error:
        raise ResourceNotFound("Employee not found") from error
    request.app.state.compliance_repository.record("employee.account_unlinked", "employee", employee.id)
    return employee


@router.get("/{employee_id}", response_model=Employee)
def get_employee(employee_id: str, request: Request) -> Employee:
    return _service(request).get_employee(employee_id)


@router.patch("/{employee_id}", response_model=Employee)
def update_employee(
    employee_id: str, payload: EmployeeUpdate, request: Request
) -> Employee:
    employee = _service(request).update_employee(employee_id, payload)
    request.app.state.compliance_repository.record("employee.updated", "employee", employee.id)
    return employee


@router.delete("/{employee_id}", response_model=Employee)
def deactivate_employee(employee_id: str, request: Request) -> Employee:
    """Deactivate the employee without removing historical references."""
    employee = _service(request).deactivate_employee(employee_id)
    request.app.state.compliance_repository.record("employee.deactivated", "employee", employee.id)
    return employee
