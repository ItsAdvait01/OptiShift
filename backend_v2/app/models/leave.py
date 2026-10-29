"""Workspace leave requests and impact/re-optimization response contracts."""

from datetime import date, datetime
from typing import Literal

from pydantic import Field, model_validator

from app.models.domain import StrictModel
from app.optimizer.model import OptimizationMetrics


LeavePeriod = Literal["full_day", "morning", "evening"]
LeaveCategory = Literal["personal", "sick", "vacation", "family", "education", "other"]
LeaveActorRole = Literal["owner", "manager", "employee", "local-development"]


class LeaveActor(StrictModel):
    """The authenticated identity that entered a leave request."""

    user_id: str | None = None
    name: str
    role: LeaveActorRole


class LeaveRequestCreate(StrictModel):
    employee_id: str = Field(min_length=1)
    start_date: date
    end_date: date
    period: LeavePeriod = "full_day"
    category: LeaveCategory
    reason: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def validate_dates(self) -> "LeaveRequestCreate":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class LeaveRequest(LeaveRequestCreate):
    id: str
    status: Literal["pending", "approved", "rejected"] = "pending"
    created_at: datetime
    updated_at: datetime
    decision_note: str | None = None
    submitted_by: LeaveActor | None = None


class LeaveDecision(StrictModel):
    note: str | None = Field(default=None, max_length=1000)


class ReplacementCandidate(StrictModel):
    employee_id: str
    employee_name: str
    qualified: bool
    skills_match_percent: float
    projected_weekly_hours: float | None
    projected_weekly_cap: float | None
    blocked_reason: str | None = None


class ImpactedShift(StrictModel):
    shift_id: str
    shift_name: str
    shift_date: date
    affected_assignment_count: int
    required_staffing: int
    current_staffing: int
    candidates: list[ReplacementCandidate]


class ImpactedTask(StrictModel):
    task_id: str
    title: str
    task_date: date
    criticality: str


class LeaveImpact(StrictModel):
    leave: LeaveRequest
    impacted_shifts: list[ImpactedShift]
    impacted_tasks: list[ImpactedTask]
    risk_level: Literal["none", "low", "medium", "high"]
    explanation: list[str]


class AssignmentChange(StrictModel):
    employee_id: str
    shift_id: str
    assigned_date: str


class ReoptimizationDiff(StrictModel):
    status: Literal["optimal", "infeasible", "error"]
    stored_as_current: bool
    before_schedule_id: str
    after_schedule_id: str | None
    assignments_added: list[AssignmentChange]
    assignments_removed: list[AssignmentChange]
    metrics_before: OptimizationMetrics
    metrics_after: OptimizationMetrics | None
    violations: list[str]
    explanation: list[str]
