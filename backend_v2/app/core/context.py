"""Request-scoped identity and workspace context.

The context is carried by a ContextVar so application-singleton repositories
can remain immutable and safe under concurrent requests. Production routes
must obtain it from the authenticated membership dependency.
"""

from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass


DEFAULT_WORKSPACE_ID = "default"


@dataclass(frozen=True)
class RequestContext:
    user_id: str | None
    workspace_id: str
    membership_id: str | None
    role: str
    authenticated: bool


_current_context: ContextVar[RequestContext] = ContextVar(
    "optishift_request_context",
    default=RequestContext(
        user_id=None,
        workspace_id=DEFAULT_WORKSPACE_ID,
        membership_id=None,
        role="owner",
        authenticated=False,
    ),
)


def get_request_context() -> RequestContext:
    return _current_context.get()


def set_request_context(context: RequestContext):
    return _current_context.set(context)


def reset_request_context(token) -> None:
    _current_context.reset(token)


def get_workspace_id() -> str:
    return get_request_context().workspace_id
