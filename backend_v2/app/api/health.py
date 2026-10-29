"""Liveness and readiness endpoints for the new API."""

from fastapi import APIRouter
from fastapi import HTTPException, Request, status

from app.data.database import connection as open_connection

router = APIRouter(tags=["health"])


@router.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "OptiShift API", "version": "2.0.0"}


@router.get("/ready")
def readiness(request: Request) -> dict[str, object]:
    """Confirm the application can reach its configured database."""
    target = request.app.state.settings.database_target
    is_postgres = isinstance(target, str) and target.startswith(("postgres://", "postgresql://"))
    try:
        with open_connection(target) as database:
            database.execute("SELECT 1").fetchone()
            migrations: list[str] = []
            if is_postgres:
                rows = database.execute(
                    "SELECT version FROM schema_migrations ORDER BY version"
                ).fetchall()
                migrations = [row["version"] for row in rows]
    except Exception as error:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The configured database is not ready.",
        ) from error

    return {
        "status": "ready",
        "database": "postgresql" if is_postgres else "sqlite",
        "migrations": migrations,
    }
