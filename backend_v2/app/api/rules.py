"""Scheduling-rule profile endpoints."""

from fastapi import APIRouter, Depends, Request

from app.core.auth import require_roles
from app.models.domain import SchedulingRules
from app.services.domain_service import DomainService

router = APIRouter(
    prefix="/api/v1/rules",
    tags=["scheduling rules"],
    dependencies=[Depends(require_roles("owner", "manager"))],
)


def _service(request: Request) -> DomainService:
    return DomainService(request.app.state.domain_repository)


@router.get("", response_model=SchedulingRules)
def get_rules(request: Request) -> SchedulingRules:
    return _service(request).get_rules()


@router.put("", response_model=SchedulingRules)
def update_rules(payload: SchedulingRules, request: Request) -> SchedulingRules:
    rules = _service(request).save_rules(payload)
    request.app.state.compliance_repository.record("rules.updated", "scheduling_rules")
    return rules
