"""Workspace profile endpoints."""

from fastapi import APIRouter, Request

from app.models.workspace import Workspace, WorkspaceUpdate
from app.services.workspace_service import WorkspaceService

router = APIRouter(prefix="/api/v1/workspace", tags=["workspace"])


def _service(request: Request) -> WorkspaceService:
    return WorkspaceService(request.app.state.workspace_repository)


@router.get("", response_model=Workspace)
def get_workspace(request: Request) -> Workspace:
    return _service(request).get_workspace()


@router.patch("", response_model=Workspace)
def update_workspace(payload: WorkspaceUpdate, request: Request) -> Workspace:
    workspace = _service(request).update_workspace(payload)
    request.app.state.compliance_repository.record("workspace.updated", "workspace", workspace.id)
    return workspace
