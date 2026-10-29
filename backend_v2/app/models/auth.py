"""Local build/test identity and workspace-membership contracts."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field, field_validator

from app.models.domain import StrictModel
from app.models.workspace import Workspace


Role = Literal["owner", "manager", "employee"]


def normalize_email(value: str) -> str:
    value = value.strip().lower()
    if "@" not in value or value.startswith("@") or value.endswith("@"):
        raise ValueError("Enter a valid email address")
    return value


class BootstrapRequest(StrictModel):
    email: str
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=200)

    @field_validator("display_name")
    @classmethod
    def trim_display_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Display name cannot be blank")
        return value

    _normalize_email = field_validator("email")(normalize_email)


class LoginRequest(StrictModel):
    email: str
    password: str = Field(min_length=1, max_length=200)

    _normalize_email = field_validator("email")(normalize_email)


class User(StrictModel):
    id: str
    email: str
    display_name: str
    status: Literal["active", "disabled"]
    created_at: datetime
    updated_at: datetime


class Membership(StrictModel):
    id: str
    workspace_id: str
    user_id: str
    role: Role
    status: Literal["active", "revoked"]
    created_at: datetime
    updated_at: datetime


class WorkspaceMembershipOption(StrictModel):
    """A selectable active membership with safe workspace display metadata."""

    membership: Membership
    workspace: Workspace


class AuthResponse(StrictModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: User
    membership: Membership


class InvitationCreate(StrictModel):
    email: str
    role: Literal["manager", "employee"]
    expires_in_hours: int = Field(default=168, ge=1, le=720)

    _normalize_email = field_validator("email")(normalize_email)


class Invitation(StrictModel):
    id: str
    workspace_id: str
    email: str
    role: Role
    invited_by_user_id: str
    expires_at: datetime
    accepted_at: datetime | None
    created_at: datetime


class InvitationCreated(StrictModel):
    invitation: Invitation
    # The token is returned once in the local build/test flow. Production email
    # delivery must never persist or log this value.
    invitation_token: str


class AcceptInvitationRequest(StrictModel):
    display_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=200)

    @field_validator("display_name")
    @classmethod
    def trim_display_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Display name cannot be blank")
        return value


class Member(StrictModel):
    user: User
    membership: Membership


class EmployeeLinkRequest(StrictModel):
    user_id: str = Field(min_length=1)
