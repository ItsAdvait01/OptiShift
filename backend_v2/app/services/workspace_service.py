"""Workspace profile business operations."""

from app.data.workspace_repository import WorkspaceRepository
from app.models.auth import WorkspaceMembershipOption
from app.models.workspace import Workspace, WorkspaceCreate, WorkspaceUpdate


class WorkspaceService:
    def __init__(self, repository: WorkspaceRepository) -> None:
        self.repository = repository

    def get_workspace(self) -> Workspace:
        return self.repository.get()

    def update_workspace(self, payload: WorkspaceUpdate) -> Workspace:
        return self.repository.update(payload)

    def create_workspace(
        self, payload: WorkspaceCreate, owner_user_id: str
    ) -> WorkspaceMembershipOption:
        return self.repository.create_workspace(payload, owner_user_id)
