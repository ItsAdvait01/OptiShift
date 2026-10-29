"""SQLite persistence for local build/test identities and memberships."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator
from uuid import uuid4

from app.core.context import DEFAULT_WORKSPACE_ID, RequestContext
from app.core.errors import ResourceConflict, ResourceNotFound
from app.data.database import DatabaseConnection, DatabaseTarget, connection as open_connection
from app.models.auth import (
    AcceptInvitationRequest,
    AuthResponse,
    Invitation,
    InvitationCreate,
    InvitationCreated,
    Member,
    Membership,
    Role,
    User,
    WorkspaceMembershipOption,
    normalize_email,
)
from app.models.workspace import Workspace


PASSWORD_ITERATIONS = 310_000


def _password_hash(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS
    )
    return f"pbkdf2_sha256${PASSWORD_ITERATIONS}${salt.hex()}${digest.hex()}"


def _password_matches(password: str, encoded: str) -> bool:
    try:
        algorithm, iterations, salt_hex, digest_hex = encoded.split("$", 3)
        if algorithm != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            bytes.fromhex(salt_hex),
            int(iterations),
        )
        return hmac.compare_digest(digest.hex(), digest_hex)
    except (TypeError, ValueError):
        return False


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AuthRepository:
    """Owns local identity, membership, session, and invitation records."""

    def __init__(self, database_path: DatabaseTarget, session_ttl_hours: int = 168) -> None:
        self.database_path = database_path
        self.session_ttl_hours = session_ttl_hours

    @contextmanager
    def _connection(self) -> Iterator[DatabaseConnection]:
        with open_connection(self.database_path) as connection:
            yield connection

    def initialize(self) -> None:
        with self._connection() as connection:
            if connection.is_postgres:
                return
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE,
                    display_name TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('active', 'disabled')),
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS workspace_memberships (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    role TEXT NOT NULL CHECK(role IN ('owner', 'manager', 'employee')),
                    status TEXT NOT NULL CHECK(status IN ('active', 'revoked')),
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    UNIQUE(workspace_id, user_id)
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    token_hash TEXT NOT NULL UNIQUE,
                    expires_at TEXT NOT NULL,
                    revoked_at TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS invitations (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    email TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('manager', 'employee')),
                    invited_by_user_id TEXT NOT NULL REFERENCES users(id),
                    token_hash TEXT NOT NULL UNIQUE,
                    expires_at TEXT NOT NULL,
                    accepted_at TEXT,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_memberships_user
                    ON workspace_memberships(user_id, status);
                CREATE INDEX IF NOT EXISTS idx_sessions_token
                    ON sessions(token_hash, revoked_at, expires_at);
                CREATE INDEX IF NOT EXISTS idx_invitations_email
                    ON invitations(workspace_id, email, accepted_at, expires_at);
                """
            )

    def user_count(self) -> int:
        with self._connection() as connection:
            row = connection.execute("SELECT COUNT(*) AS count FROM users").fetchone()
        return int(row["count"])

    def bootstrap_owner(
        self, email: str, display_name: str, password: str
    ) -> AuthResponse:
        email = normalize_email(email)
        now = _now()
        user_id = f"user_{uuid4().hex[:16]}"
        membership_id = f"membership_{uuid4().hex[:16]}"
        with self._connection() as connection:
            existing = connection.execute("SELECT COUNT(*) AS count FROM users").fetchone()
            if int(existing["count"]) > 0:
                raise ResourceConflict("Initial owner bootstrap has already been completed.")
            connection.execute(
                """INSERT INTO users
                   (id, email, display_name, password_hash, status, created_at, updated_at)
                   VALUES (?, ?, ?, ?, 'active', ?, ?)""",
                (user_id, email, display_name.strip(), _password_hash(password), now.isoformat(), now.isoformat()),
            )
            connection.execute(
                """INSERT INTO workspace_memberships
                   (id, workspace_id, user_id, role, status, created_at, updated_at)
                   VALUES (?, ?, ?, 'owner', 'active', ?, ?)""",
                (membership_id, DEFAULT_WORKSPACE_ID, user_id, now.isoformat(), now.isoformat()),
            )
            token = self._create_session(connection, user_id, now)
        return self._auth_response(token, user_id, membership_id)

    def login(self, email: str, password: str) -> AuthResponse:
        normalized = normalize_email(email)
        with self._connection() as connection:
            row = connection.execute(
                "SELECT * FROM users WHERE email = ? AND status = 'active'",
                (normalized,),
            ).fetchone()
            if row is None or not _password_matches(password, row["password_hash"]):
                raise ResourceNotFound("Invalid email or password.")
            membership = connection.execute(
                """SELECT * FROM workspace_memberships
                   WHERE user_id = ? AND status = 'active'
                   ORDER BY created_at, id LIMIT 1""",
                (row["id"],),
            ).fetchone()
            if membership is None:
                raise ResourceNotFound("No active workspace membership exists for this account.")
            token = self._create_session(connection, row["id"], _now())
        return self._auth_response(token, row["id"], membership["id"])

    def _create_session(self, connection: sqlite3.Connection, user_id: str, now: datetime) -> str:
        token = secrets.token_urlsafe(32)
        connection.execute(
            """INSERT INTO sessions
               (id, user_id, token_hash, expires_at, revoked_at, created_at)
               VALUES (?, ?, ?, ?, NULL, ?)""",
            (
                f"session_{uuid4().hex[:16]}",
                user_id,
                _token_hash(token),
                (now + timedelta(hours=self.session_ttl_hours)).isoformat(),
                now.isoformat(),
            ),
        )
        return token

    def _auth_response(self, token: str, user_id: str, membership_id: str) -> AuthResponse:
        with self._connection() as connection:
            user = connection.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            membership = connection.execute(
                "SELECT * FROM workspace_memberships WHERE id = ?", (membership_id,)
            ).fetchone()
        if user is None or membership is None:
            raise ResourceNotFound("Authentication record no longer exists.")
        return AuthResponse(
            access_token=token,
            user=_user_model(user),
            membership=_membership_model(membership),
        )

    def revoke_session(self, token: str) -> None:
        with self._connection() as connection:
            connection.execute(
                "UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL",
                (_now().isoformat(), _token_hash(token)),
            )

    def resolve_session(
        self, token: str, workspace_id: str | None = None
    ) -> tuple[RequestContext, User, Membership] | None:
        now = _now()
        with self._connection() as connection:
            workspace_clause = "AND memberships.workspace_id = ?" if workspace_id else ""
            parameters = [_token_hash(token), now.isoformat()]
            if workspace_id:
                parameters.append(workspace_id)
            row = connection.execute(
                f"""SELECT users.*, sessions.expires_at, memberships.id AS membership_id,
                          memberships.workspace_id, memberships.role, memberships.status AS membership_status,
                          memberships.created_at AS membership_created_at,
                          memberships.updated_at AS membership_updated_at
                   FROM sessions
                   JOIN users ON users.id = sessions.user_id
                   JOIN workspace_memberships memberships ON memberships.user_id = users.id
                   WHERE sessions.token_hash = ? AND sessions.revoked_at IS NULL
                     AND sessions.expires_at > ? AND users.status = 'active'
                     AND memberships.status = 'active' {workspace_clause}
                   ORDER BY memberships.created_at, memberships.id LIMIT 1""",
                tuple(parameters),
            ).fetchone()
        if row is None:
            return None
        user = _user_model(row)
        membership = Membership(
            id=row["membership_id"],
            workspace_id=row["workspace_id"],
            user_id=row["id"],
            role=row["role"],
            status=row["membership_status"],
            created_at=row["membership_created_at"],
            updated_at=row["membership_updated_at"],
        )
        context = RequestContext(
            user_id=user.id,
            workspace_id=membership.workspace_id,
            membership_id=membership.id,
            role=membership.role,
            authenticated=True,
        )
        return context, user, membership

    def list_user_memberships(self, user_id: str) -> list[Membership]:
        with self._connection() as connection:
            rows = connection.execute(
                """SELECT * FROM workspace_memberships
                   WHERE user_id = ? AND status = 'active'
                   ORDER BY created_at, id""",
                (user_id,),
            ).fetchall()
        return [_membership_model(row) for row in rows]

    def list_user_workspace_options(self, user_id: str) -> list[WorkspaceMembershipOption]:
        with self._connection() as connection:
            rows = connection.execute(
                """SELECT memberships.*, workspaces.name, workspaces.location,
                          workspaces.timezone, workspaces.currency,
                          workspaces.created_at AS workspace_created_at,
                          workspaces.updated_at AS workspace_updated_at
                   FROM workspace_memberships memberships
                   JOIN workspaces ON workspaces.id = memberships.workspace_id
                   WHERE memberships.user_id = ? AND memberships.status = 'active'
                   ORDER BY memberships.created_at, memberships.id""",
                (user_id,),
            ).fetchall()
        return [
            WorkspaceMembershipOption(
                membership=_membership_model(row),
                workspace=Workspace(
                    id=row["workspace_id"],
                    name=row["name"],
                    location=row["location"],
                    timezone=row["timezone"],
                    currency=row["currency"],
                    created_at=row["workspace_created_at"],
                    updated_at=row["workspace_updated_at"],
                ),
            )
            for row in rows
        ]

    def get_active_membership(self, workspace_id: str, user_id: str) -> Membership | None:
        with self._connection() as connection:
            row = connection.execute(
                """SELECT * FROM workspace_memberships
                   WHERE workspace_id = ? AND user_id = ? AND status = 'active'""",
                (workspace_id, user_id),
            ).fetchone()
        return _membership_model(row) if row else None

    def get_current_user(self, user_id: str) -> User:
        with self._connection() as connection:
            row = connection.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if row is None:
            raise ResourceNotFound("User not found.")
        return _user_model(row)

    def create_invitation(
        self, workspace_id: str, invited_by_user_id: str, payload: InvitationCreate
    ) -> InvitationCreated:
        email = normalize_email(payload.email)
        now = _now()
        invitation_id = f"invite_{uuid4().hex[:16]}"
        raw_token = secrets.token_urlsafe(32)
        expires_at = now + timedelta(hours=payload.expires_in_hours)
        with self._connection() as connection:
            connection.execute(
                """INSERT INTO invitations
                   (id, workspace_id, email, role, invited_by_user_id, token_hash,
                    expires_at, accepted_at, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)""",
                (invitation_id, workspace_id, email, payload.role, invited_by_user_id,
                 _token_hash(raw_token), expires_at.isoformat(), now.isoformat()),
            )
            row = connection.execute(
                "SELECT * FROM invitations WHERE id = ?", (invitation_id,)
            ).fetchone()
        return InvitationCreated(invitation=_invitation_model(row), invitation_token=raw_token)

    def accept_invitation(
        self, raw_token: str, payload: AcceptInvitationRequest
    ) -> AuthResponse:
        now = _now()
        with self._connection() as connection:
            invitation = connection.execute(
                """SELECT * FROM invitations
                   WHERE token_hash = ? AND accepted_at IS NULL AND expires_at > ?""",
                (_token_hash(raw_token), now.isoformat()),
            ).fetchone()
            if invitation is None:
                raise ResourceNotFound("Invitation is invalid, expired, or already accepted.")
            existing = connection.execute(
                "SELECT * FROM users WHERE email = ?", (invitation["email"],)
            ).fetchone()
            if existing is not None:
                raise ResourceConflict("An account already exists for this invitation email.")
            user_id = f"user_{uuid4().hex[:16]}"
            membership_id = f"membership_{uuid4().hex[:16]}"
            connection.execute(
                """INSERT INTO users
                   (id, email, display_name, password_hash, status, created_at, updated_at)
                   VALUES (?, ?, ?, ?, 'active', ?, ?)""",
                (user_id, invitation["email"], payload.display_name.strip(),
                 _password_hash(payload.password), now.isoformat(), now.isoformat()),
            )
            connection.execute(
                """INSERT INTO workspace_memberships
                   (id, workspace_id, user_id, role, status, created_at, updated_at)
                   VALUES (?, ?, ?, ?, 'active', ?, ?)""",
                (membership_id, invitation["workspace_id"], user_id, invitation["role"],
                 now.isoformat(), now.isoformat()),
            )
            connection.execute(
                "UPDATE invitations SET accepted_at = ? WHERE id = ?",
                (now.isoformat(), invitation["id"]),
            )
            token = self._create_session(connection, user_id, now)
        return self._auth_response(token, user_id, membership_id)

    def list_members(self, workspace_id: str) -> list[Member]:
        with self._connection() as connection:
            rows = connection.execute(
                """SELECT users.*, memberships.id AS membership_id,
                          memberships.workspace_id, memberships.role,
                          memberships.status AS membership_status,
                          memberships.created_at AS membership_created_at,
                          memberships.updated_at AS membership_updated_at
                   FROM workspace_memberships memberships
                   JOIN users ON users.id = memberships.user_id
                   WHERE memberships.workspace_id = ?
                   ORDER BY users.display_name, users.id""",
                (workspace_id,),
            ).fetchall()
        return [
            Member(
                user=_user_model(row),
                membership=Membership(
                    id=row["membership_id"], workspace_id=row["workspace_id"],
                    user_id=row["id"], role=row["role"], status=row["membership_status"],
                    created_at=row["membership_created_at"],
                    updated_at=row["membership_updated_at"],
                ),
            )
            for row in rows
        ]

    def update_role(self, workspace_id: str, membership_id: str, role: Role) -> Membership:
        if role not in {"owner", "manager", "employee"}:
            raise ResourceConflict("Unsupported workspace role.")
        now = _now().isoformat()
        with self._connection() as connection:
            current = connection.execute(
                """SELECT role FROM workspace_memberships
                   WHERE id = ? AND workspace_id = ? AND status = 'active'""",
                (membership_id, workspace_id),
            ).fetchone()
            if current is None:
                raise ResourceNotFound("Workspace membership not found.")
            if current["role"] == "owner" and role != "owner":
                owner_count = connection.execute(
                    """SELECT COUNT(*) AS count FROM workspace_memberships
                       WHERE workspace_id = ? AND role = 'owner' AND status = 'active'""",
                    (workspace_id,),
                ).fetchone()["count"]
                if int(owner_count) <= 1:
                    raise ResourceConflict("The workspace must keep at least one active owner.")
            cursor = connection.execute(
                """UPDATE workspace_memberships SET role = ?, updated_at = ?
                   WHERE id = ? AND workspace_id = ? AND status = 'active'""",
                (role, now, membership_id, workspace_id),
            )
            if cursor.rowcount == 0:
                raise ResourceNotFound("Workspace membership not found.")
            row = connection.execute(
                "SELECT * FROM workspace_memberships WHERE id = ?", (membership_id,)
            ).fetchone()
        return _membership_model(row)

    def revoke_membership(self, workspace_id: str, membership_id: str) -> Membership:
        now = _now().isoformat()
        with self._connection() as connection:
            membership = connection.execute(
                "SELECT * FROM workspace_memberships WHERE id = ? AND workspace_id = ?",
                (membership_id, workspace_id),
            ).fetchone()
            if membership is None:
                raise ResourceNotFound("Workspace membership not found.")
            if membership["role"] == "owner":
                raise ResourceConflict("The workspace owner cannot be revoked.")
            connection.execute(
                "UPDATE workspace_memberships SET status = 'revoked', updated_at = ? WHERE id = ?",
                (now, membership_id),
            )
            row = connection.execute(
                "SELECT * FROM workspace_memberships WHERE id = ?", (membership_id,)
            ).fetchone()
        return _membership_model(row)


def _user_model(row: sqlite3.Row) -> User:
    return User.model_validate(
        {
            "id": row["id"],
            "email": row["email"],
            "display_name": row["display_name"],
            "status": row["status"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }
    )


def _membership_model(row: sqlite3.Row) -> Membership:
    return Membership.model_validate(
        {
            "id": row["id"],
            "workspace_id": row["workspace_id"],
            "user_id": row["user_id"],
            "role": row["role"],
            "status": row["status"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }
    )


def _invitation_model(row: sqlite3.Row) -> Invitation:
    return Invitation.model_validate(
        {
            "id": row["id"],
            "workspace_id": row["workspace_id"],
            "email": row["email"],
            "role": row["role"],
            "invited_by_user_id": row["invited_by_user_id"],
            "expires_at": row["expires_at"],
            "accepted_at": row["accepted_at"],
            "created_at": row["created_at"],
        }
    )
