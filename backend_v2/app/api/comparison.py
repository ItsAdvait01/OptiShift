"""Thin workspace comparison endpoints."""

from fastapi import APIRouter, Depends, Request

from app.core.auth import require_roles
from app.data.comparison_repository import ComparisonRepository
from app.models.comparison import ComparisonEnvelope
from app.services.comparison_service import ComparisonService

router = APIRouter(
    prefix="/api/v1",
    tags=["comparison"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> ComparisonService:
    return ComparisonService(request.app.state.comparison_repository, request.app.state.domain_repository,
                              request.app.state.schedule_repository, request.app.state.workspace_repository,
                              request.app.state.leave_repository,
                              request.app.state.directive_repository)


@router.get("/comparison", response_model=ComparisonEnvelope)
def get_comparison(request: Request) -> ComparisonEnvelope:
    return _service(request).get_workspace_comparison()


@router.post("/comparison", response_model=ComparisonEnvelope)
def create_comparison(request: Request) -> ComparisonEnvelope:
    comparison = _service(request).create_workspace_comparison()
    if comparison.comparison:
        request.app.state.compliance_repository.record("comparison.created", "comparison", comparison.comparison.id)
    return comparison
