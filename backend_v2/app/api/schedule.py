"""Thin endpoints for generating, publishing, and reading schedules."""

from fastapi import APIRouter, Depends, Request, Response
from typing import Annotated

from app.core.auth import require_roles
from app.core.context import RequestContext
from app.models.schedule import (
    ScheduleEnvelope,
    ScheduleGenerationRequest,
    ScheduleGenerationResponse,
    SchedulePublication,
    SchedulePublicationEnvelope,
    SchedulePublishRequest,
    SchedulePublishResponse,
    ScheduleVersionSummary,
    ScheduleDiff,
)
from app.services.schedule_service import ScheduleService

router = APIRouter(
    prefix="/api/v1",
    tags=["schedule"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> ScheduleService:
    return ScheduleService(
        request.app.state.domain_repository,
        request.app.state.schedule_repository,
        request.app.state.leave_repository,
        request.app.state.directive_repository,
    )


@router.get("/schedule", response_model=ScheduleEnvelope)
def get_schedule(request: Request) -> ScheduleEnvelope:
    return _service(request).get_current()


@router.get("/schedule/published", response_model=SchedulePublicationEnvelope)
def get_published_schedule(request: Request) -> SchedulePublicationEnvelope:
    return _service(request).get_published()


@router.get("/schedule/versions", response_model=list[ScheduleVersionSummary])
def list_schedule_versions(request: Request) -> list[ScheduleVersionSummary]:
    return _service(request).list_published_versions()


@router.get("/schedule/diff", response_model=ScheduleDiff)
def diff_current_schedule(request: Request) -> ScheduleDiff:
    return _service(request).diff_current_against_published()


@router.get("/schedule/versions/{version_number}/diff", response_model=ScheduleDiff)
def diff_schedule_version(
    version_number: int,
    request: Request,
    against_version: int | None = None,
) -> ScheduleDiff:
    return _service(request).diff_version(version_number, against_version)


@router.get("/schedule/versions/{version_number}", response_model=SchedulePublication)
def get_schedule_version(version_number: int, request: Request) -> SchedulePublication:
    return _service(request).get_published_version(version_number)


@router.get("/schedule/published/export")
def export_published_schedule(request: Request) -> Response:
    csv_content = _service(request).export_published_csv()
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": "attachment; filename=optishift-published-schedule.csv",
        },
    )


@router.post("/schedule/publish", response_model=SchedulePublishResponse)
def publish_schedule(
    payload: SchedulePublishRequest,
    request: Request,
    context: Annotated[RequestContext, Depends(require_roles("owner", "manager"))],
) -> SchedulePublishResponse:
    actor = getattr(request.state, "auth_user", None)
    actor_name = actor.display_name if actor is not None else "Local development"
    result = _service(request).publish(
        payload.schedule_id,
        context.user_id,
        actor_name,
    )
    if not result.already_published:
        request.app.state.compliance_repository.record(
            "schedule.published",
            "schedule_version",
            result.publication.version.id,
            {
                "version": result.publication.version.version,
                "schedule_id": result.publication.version.schedule_id,
            },
        )
    return result


@router.post("/optimize", response_model=ScheduleGenerationResponse)
def generate_schedule(
    request: Request, payload: ScheduleGenerationRequest
) -> ScheduleGenerationResponse:
    result = _service(request).generate(payload)
    request.app.state.compliance_repository.record(
        "schedule.generated",
        "schedule_run",
        result.run_id,
        {"status": result.status, "stored_as_current": result.stored_as_current},
    )
    return result
