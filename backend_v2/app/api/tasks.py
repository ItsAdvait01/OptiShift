"""Operational task endpoints used by leave-impact workflows later."""

from fastapi import APIRouter, Depends, Request, Response, status

from app.core.auth import require_roles
from app.models.domain import Task, TaskCreate, TaskUpdate
from app.services.domain_service import DomainService

router = APIRouter(
    prefix="/api/v1/tasks",
    tags=["tasks"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> DomainService:
    return DomainService(request.app.state.domain_repository)


@router.get("", response_model=list[Task])
def list_tasks(request: Request) -> list[Task]:
    return _service(request).list_tasks()


@router.post("", response_model=Task, status_code=status.HTTP_201_CREATED)
def create_task(payload: TaskCreate, request: Request) -> Task:
    item = _service(request).create_task(payload)
    request.app.state.compliance_repository.record("task.created", "task", item.id)
    return item


@router.get("/{task_id}", response_model=Task)
def get_task(task_id: str, request: Request) -> Task:
    return _service(request).get_task(task_id)


@router.patch("/{task_id}", response_model=Task)
def update_task(task_id: str, payload: TaskUpdate, request: Request) -> Task:
    item = _service(request).update_task(task_id, payload)
    request.app.state.compliance_repository.record("task.updated", "task", item.id)
    return item


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: str, request: Request) -> Response:
    _service(request).delete_task(task_id)
    request.app.state.compliance_repository.record("task.deleted", "task", task_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
