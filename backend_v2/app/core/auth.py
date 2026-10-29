"""Authentication and authorization dependencies for the local identity slice."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.context import (
    DEFAULT_WORKSPACE_ID,
    RequestContext,
    reset_request_context,
    set_request_context,
)

bearer_scheme = HTTPBearer(auto_error=False)


async def require_auth_context(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
):
    """Resolve the authenticated membership and bind its workspace context.

    Compatibility mode deliberately exists only while the current local
    frontend is being connected to login. Set OPTISHIFT_AUTH_REQUIRED=true for
    strict behavior; public deployments must use strict behavior.
    """

    repository = request.app.state.auth_repository
    context: RequestContext
    identity = None
    raw_token = credentials.credentials if credentials else None
    if raw_token:
        identity = repository.resolve_session(
            raw_token, request.headers.get("X-OptiShift-Workspace")
        )
        if identity is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication session is invalid or expired.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        context, user, membership = identity
        request.state.auth_user = user
        request.state.auth_membership = membership
    elif request.app.state.settings.auth_required:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication is required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    else:
        context = RequestContext(
            user_id=None,
            workspace_id=DEFAULT_WORKSPACE_ID,
            membership_id=None,
            role="owner",
            authenticated=False,
        )
    token = set_request_context(context)
    request.state.auth_context = context
    try:
        yield context
    finally:
        reset_request_context(token)


def require_roles(*roles: str) -> Callable[..., Awaitable[RequestContext]]:
    async def dependency(
        context: Annotated[RequestContext, Depends(require_auth_context)],
    ) -> RequestContext:
        if context.role not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your workspace role cannot perform this action.",
            )
        return context

    return dependency
