"""Fresh OptiShift FastAPI application."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from app.api.employees import router as employees_router
from app.api.auth import router as auth_router
from app.api.auth import workspace_router as workspace_access_router
from app.api.compliance import router as compliance_router
from app.api.comparison import router as comparison_router
from app.api.demo import router as demo_router
from app.api.health import router as health_router
from app.api.leave import router as leave_router
from app.api.requirements import router as requirements_router
from app.api.rules import router as rules_router
from app.api.schedule import router as schedule_router
from app.api.self_service import router as self_service_router
from app.api.shift_templates import router as shift_templates_router
from app.api.shifts import router as shifts_router
from app.api.tasks import router as tasks_router
from app.api.workspace import router as workspace_router
from app.api.copilot import router as copilot_router
from app.core.config import Settings
from app.core.auth import require_auth_context
from app.core.errors import InvalidReference, ResourceConflict, ResourceNotFound
from app.data.domain_repository import DomainRepository
from app.data.auth_repository import AuthRepository
from app.data.compliance_repository import ComplianceRepository
from app.data.leave_repository import LeaveRepository
from app.data.database import transaction as open_transaction
from app.data.migrations import run_postgres_migrations
from app.data.comparison_repository import ComparisonRepository
from app.data.schedule_repository import ScheduleRepository
from app.data.workspace_repository import WorkspaceRepository
from app.data.directive_repository import DirectiveRepository


def create_app(settings: Settings | None = None) -> FastAPI:
    configured = settings or Settings.from_environment()
    configured.validate()
    database_target = configured.database_target
    repository = WorkspaceRepository(
        database_target,
        default_name=configured.default_workspace_name,
        default_location=configured.default_workspace_location,
        default_timezone=configured.default_workspace_timezone,
        default_currency=configured.default_workspace_currency,
    )
    domain_repository = DomainRepository(database_target)
    schedule_repository = ScheduleRepository(database_target)
    comparison_repository = ComparisonRepository(database_target)
    leave_repository = LeaveRepository(database_target)
    auth_repository = AuthRepository(
        database_target,
        session_ttl_hours=configured.session_ttl_hours,
    )
    compliance_repository = ComplianceRepository(database_target)
    directive_repository = DirectiveRepository(database_target)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if configured.run_migrations and isinstance(database_target, str) and database_target.startswith(
            ("postgres://", "postgresql://")
        ):
            run_postgres_migrations(configured.migration_target)
        repository.initialize()
        auth_repository.initialize()
        compliance_repository.initialize()
        domain_repository.initialize()
        schedule_repository.initialize()
        comparison_repository.initialize()
        leave_repository.initialize()
        directive_repository.initialize()
        yield

    app = FastAPI(
        title="OptiShift API",
        description="Greenfield backend for OptiShift workforce scheduling.",
        version="2.0.0",
        lifespan=lifespan,
    )
    app.state.workspace_repository = repository
    app.state.auth_repository = auth_repository
    app.state.compliance_repository = compliance_repository
    app.state.settings = configured
    app.state.domain_repository = domain_repository
    app.state.schedule_repository = schedule_repository
    app.state.comparison_repository = comparison_repository
    app.state.leave_repository = leave_repository
    app.state.directive_repository = directive_repository
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(configured.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-OptiShift-Workspace"],
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault(
            "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
        )
        if request.url.scheme == "https":
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        return response

    @app.middleware("http")
    async def request_transaction(request: Request, call_next):
        if request.url.path == "/health":
            return await call_next(request)
        with open_transaction(database_target):
            return await call_next(request)

    app.include_router(health_router)
    app.include_router(auth_router)
    app.include_router(workspace_access_router)
    app.include_router(compliance_router, dependencies=[Depends(require_auth_context)])
    protected = [Depends(require_auth_context)]
    app.include_router(workspace_router, dependencies=protected)
    app.include_router(employees_router, dependencies=protected)
    app.include_router(shift_templates_router, dependencies=protected)
    app.include_router(shifts_router, dependencies=protected)
    app.include_router(requirements_router, dependencies=protected)
    app.include_router(tasks_router, dependencies=protected)
    app.include_router(rules_router, dependencies=protected)
    app.include_router(schedule_router, dependencies=protected)
    app.include_router(self_service_router, dependencies=protected)
    app.include_router(comparison_router, dependencies=protected)
    app.include_router(demo_router, dependencies=protected)
    app.include_router(leave_router, dependencies=protected)
    app.include_router(copilot_router)

    @app.exception_handler(ResourceNotFound)
    async def not_found(_: Request, error: ResourceNotFound) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(error)})

    @app.exception_handler(ResourceConflict)
    async def conflict(_: Request, error: ResourceConflict) -> JSONResponse:
        return JSONResponse(
            status_code=409,
            content={"detail": str(error)},
        )

    @app.exception_handler(InvalidReference)
    async def invalid_reference(_: Request, error: InvalidReference) -> JSONResponse:
        return JSONResponse(status_code=422, content={"detail": str(error)})

    return app


app = create_app()
