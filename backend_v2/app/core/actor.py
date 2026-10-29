"""Helpers for attaching the request identity to user-visible records."""

from __future__ import annotations

from fastapi import Request

from app.core.context import get_request_context
from app.models.leave import LeaveActor


def leave_actor(request: Request) -> LeaveActor:
    """Return the authenticated user that entered a leave request.

    Compatibility mode has no user identity, but keeping an explicit local
    actor makes legacy/local-created records distinguishable from employee or
    manager submissions.
    """

    user = getattr(request.state, "auth_user", None)
    context = get_request_context()
    if user is not None and context.authenticated:
        return LeaveActor(user_id=user.id, name=user.display_name, role=context.role)
    return LeaveActor(user_id=None, name="Local development", role="local-development")
