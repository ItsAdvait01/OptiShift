"""Thin endpoints for the isolated, versioned demo scenario."""

from fastapi import APIRouter, Request

from app.data.comparison_repository import ComparisonRepository
from app.models.comparison import ComparisonEnvelope, DemoDataset, DemoResetResponse
from app.services.comparison_service import ComparisonService

router = APIRouter(prefix="/api/v1/demo", tags=["demo"])


def _service(request: Request) -> ComparisonService:
    return ComparisonService(request.app.state.comparison_repository, request.app.state.domain_repository,
                             request.app.state.schedule_repository, request.app.state.workspace_repository,
                             request.app.state.leave_repository)


@router.get("", response_model=DemoDataset)
def get_demo(request: Request) -> DemoDataset:
    return _service(request).get_demo_dataset()


@router.post("/run", response_model=ComparisonEnvelope)
def run_demo(request: Request) -> ComparisonEnvelope:
    return _service(request).run_demo()


@router.get("/comparison", response_model=ComparisonEnvelope)
def get_demo_comparison(request: Request) -> ComparisonEnvelope:
    return _service(request).get_demo_comparison()


@router.post("/reset", response_model=DemoResetResponse)
def reset_demo(request: Request) -> DemoResetResponse:
    return DemoResetResponse(reset=_service(request).reset_demo())
