"""Environment-backed settings for the new backend."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


def _split_origins(value: str) -> tuple[str, ...]:
    return tuple(origin.strip() for origin in value.split(",") if origin.strip())


@dataclass(frozen=True)
class Settings:
    database_path: Path | str
    cors_origins: tuple[str, ...]
    default_workspace_name: str
    default_workspace_location: str
    default_workspace_timezone: str
    default_workspace_currency: str
    auth_required: bool = False
    session_ttl_hours: int = 24 * 7
    database_url: str | None = None
    migration_database_url: str | None = None
    runtime_env: str = "local"
    run_migrations: bool = True

    @property
    def database_target(self) -> Path | str:
        return self.database_url or self.database_path

    @property
    def migration_target(self) -> Path | str:
        return self.migration_database_url or self.database_target

    def validate(self) -> None:
        """Reject unsafe combinations for staging and production startup."""
        if self.runtime_env not in {"local", "staging", "production"}:
            raise ValueError("OPTISHIFT_RUNTIME_ENV must be local, staging, or production")
        if self.runtime_env in {"staging", "production"}:
            if not self.auth_required:
                raise ValueError("strict authentication is required outside local development")
            if not self.database_url or not self.database_url.startswith(
                ("postgres://", "postgresql://")
            ):
                raise ValueError("staging and production require PostgreSQL")
            if not self.cors_origins or "*" in self.cors_origins:
                raise ValueError("staging and production require an exact CORS allowlist")
            if self.migration_database_url and not self.migration_database_url.startswith(
                ("postgres://", "postgresql://")
            ):
                raise ValueError("the migration database must be PostgreSQL")

    @classmethod
    def from_environment(cls) -> "Settings":
        return cls(
            database_path=Path(
                os.getenv("OPTISHIFT_DATABASE_PATH", "data/optishift.sqlite3")
            ),
            cors_origins=_split_origins(
                os.getenv(
                    "OPTISHIFT_CORS_ORIGINS",
                    "http://localhost:5176,http://localhost:5173",
                )
            ),
            default_workspace_name=os.getenv(
                "OPTISHIFT_DEFAULT_WORKSPACE_NAME", "OptiShift Workspace"
            ),
            default_workspace_location=os.getenv(
                "OPTISHIFT_DEFAULT_WORKSPACE_LOCATION", ""
            ),
            default_workspace_timezone=os.getenv(
                "OPTISHIFT_DEFAULT_WORKSPACE_TIMEZONE", "Asia/Kolkata"
            ),
            default_workspace_currency=os.getenv(
                "OPTISHIFT_DEFAULT_WORKSPACE_CURRENCY", "INR"
            ),
            auth_required=os.getenv("OPTISHIFT_AUTH_REQUIRED", "false").lower()
            in {"1", "true", "yes", "on"},
            session_ttl_hours=int(os.getenv("OPTISHIFT_SESSION_TTL_HOURS", "168")),
            database_url=os.getenv("OPTISHIFT_DATABASE_URL") or None,
            migration_database_url=os.getenv("OPTISHIFT_MIGRATION_DATABASE_URL") or None,
            runtime_env=os.getenv("OPTISHIFT_RUNTIME_ENV", "local").lower(),
            run_migrations=os.getenv("OPTISHIFT_RUN_MIGRATIONS", "true").lower()
            in {"1", "true", "yes", "on"},
        )
