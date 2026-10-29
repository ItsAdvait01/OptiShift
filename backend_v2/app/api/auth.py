"""Local build/test authentication, invitations, and membership endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.auth import require_auth_context, require_roles
from app.core.context import RequestContext
from app.core.errors import ResourceConflict, ResourceNotFound
from app.models.auth import (
    AcceptInvitationRequest,
    AuthResponse,
    BootstrapRequest,
    InvitationCreate,
    InvitationCreated,
    LoginRequest,
    Member,
    Membership,
    WorkspaceMembershipOption,
)
from app.models.workspace import WorkspaceCreate
from app.services.workspace_service import WorkspaceService

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])
workspace_router = APIRouter(prefix="/api/v1/workspace", tags=["workspace access"])
logout_bearer = HTTPBearer(auto_error=False)


@router.post("/bootstrap", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def bootstrap(payload: BootstrapRequest, request: Request) -> AuthResponse:
    repository = request.app.state.auth_repository
    if repository.user_count() > 0:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Initial owner bootstrap has already been completed.")
    try:
        response = repository.bootstrap_owner(payload.email, payload.display_name, payload.password)
        request.app.state.compliance_repository.record("account.bootstrapped", "user", response.user.id)
        return response
    except ResourceConflict as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error


@router.post("/login", response_model=AuthResponse)
def login(payload: LoginRequest, request: Request) -> AuthResponse:
    try:
        return request.app.state.auth_repository.login(payload.email, payload.password)
    except ResourceNotFound as error:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from error


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
def logout(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(logout_bearer)],
    _: Annotated[RequestContext, Depends(require_auth_context)],
) -> Response:
    if credentials:
        request.app.state.auth_repository.revoke_session(credentials.credentials)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=Member)
def me(
    request: Request,
    context: Annotated[RequestContext, Depends(require_auth_context)],
) -> Member:
    if not context.authenticated:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Login is required.")
    return Member(
        user=request.state.auth_user,
        membership=request.state.auth_membership,
    )


@router.get("/workspaces", response_model=list[WorkspaceMembershipOption])
def list_user_workspaces(
    request: Request,
    context: Annotated[RequestContext, Depends(require_auth_context)],
) -> list[WorkspaceMembershipOption]:
    if not context.user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Login is required.")
    return request.app.state.auth_repository.list_user_workspace_options(context.user_id)


@router.post(
    "/workspaces",
    response_model=WorkspaceMembershipOption,
    status_code=status.HTTP_201_CREATED,
)
def create_workspace(
    payload: WorkspaceCreate,
    request: Request,
    context: Annotated[RequestContext, Depends(require_auth_context)],
) -> WorkspaceMembershipOption:
    if not context.user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Login is required.")
    return WorkspaceService(request.app.state.workspace_repository).create_workspace(
        payload, context.user_id
    )


@router.post("/invitations/{invitation_token}/accept", response_model=AuthResponse)
def accept_invitation(
    invitation_token: str,
    payload: AcceptInvitationRequest,
    request: Request,
) -> AuthResponse:
    try:
        return request.app.state.auth_repository.accept_invitation(invitation_token, payload)
    except ResourceNotFound as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except ResourceConflict as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error


@workspace_router.get("/members", response_model=list[Member])
def list_members(
    request: Request,
    context: Annotated[RequestContext, Depends(require_auth_context)],
) -> list[Member]:
    if context.role not in {"owner", "manager"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only owners and managers can view workspace members.")
    return request.app.state.auth_repository.list_members(context.workspace_id)


@workspace_router.post("/invitations", response_model=InvitationCreated, status_code=status.HTTP_201_CREATED)
def create_invitation(
    payload: InvitationCreate,
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("owner"))],
) -> InvitationCreated:
    if not context.user_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Login is required.")
    try:
        created = request.app.state.auth_repository.create_invitation(
            context.workspace_id, context.user_id, payload
        )
        request.app.state.compliance_repository.record("member.invited", "invitation", created.invitation.id, {"role": created.invitation.role})
        return created
    except ResourceConflict as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error


@workspace_router.patch("/members/{membership_id}/role", response_model=Membership)
def update_member_role(
    membership_id: str,
    payload: dict[str, str],
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("owner"))],
) -> Membership:
    role = payload.get("role")
    if role not in {"owner", "manager", "employee"}:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unsupported workspace role.")
    try:
        membership = request.app.state.auth_repository.update_role(context.workspace_id, membership_id, role)
        request.app.state.compliance_repository.record("member.role_updated", "membership", membership.id, {"role": role})
        return membership
    except ResourceNotFound as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except ResourceConflict as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error


@workspace_router.delete("/members/{membership_id}", response_model=Membership)
def revoke_member(
    membership_id: str,
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("owner"))],
) -> Membership:
    try:
        membership = request.app.state.auth_repository.revoke_membership(context.workspace_id, membership_id)
        request.app.state.compliance_repository.record("member.revoked", "membership", membership.id)
        return membership
    except ResourceNotFound as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except ResourceConflict as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
