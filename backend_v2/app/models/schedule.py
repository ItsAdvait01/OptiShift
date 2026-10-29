"""Schedule-generation request and authoritative schedule response models."""

from __future__ import annotations

from datetime import date, datetime

from pydantic import Field, model_validator

from app.models.domain import DatedShift, Employee, SchedulingRules, StaffingRequirement, StrictModel
from app.models.leave import LeaveRequest
from app.optimizer.model import Assignment, OptimizationMetrics, ObjectiveBreakdown, SolverInfo


class ScheduleGenerationRequest(StrictModel):
    """Explicit UI-selected date window; scheduling inputs stay server-owned."""

    start_date: date
    end_date: date

    @model_validator(mode="after")
    def validate_date_window(self) -> "ScheduleGenerationRequest":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class ScheduleInputSnapshot(StrictModel):
    workspace_id: str
    start_date: date
    end_date: date
    employees: list[Employee]
    shifts: list[DatedShift]
    requirements: list[StaffingRequirement]
    rules: SchedulingRules
    leave_requests: list[LeaveRequest] = Field(default_factory=list)


class CurrentSchedule(StrictModel):
    id: str
    generated_at: datetime
    status: str = "optimal"
    assignments: list[Assignment]
    shifts: list[DatedShift]
    employees: list[Employee]
    requirements: list[StaffingRequirement]
    rules: SchedulingRules
    metrics: OptimizationMetrics
    objective_breakdown: ObjectiveBreakdown
    explanation: list[str]
    solver: SolverInfo
    input_snapshot: ScheduleInputSnapshot
    input_hash: str


class ScheduleEnvelope(StrictModel):
    has_schedule: bool
    schedule: CurrentSchedule | None
    is_stale: bool = False


class SchedulePublishRequest(StrictModel):
    schedule_id: str = Field(min_length=1)


class ScheduleVersionSummary(StrictModel):
    id: str
    version: int
    schedule_id: str
    published_at: datetime
    published_by_user_id: str | None
    published_by_name: str
    is_current: bool


class SchedulePublication(StrictModel):
    version: ScheduleVersionSummary
    schedule: CurrentSchedule


class SchedulePublicationEnvelope(StrictModel):
    has_published: bool
    publication: SchedulePublication | None


class SchedulePublishResponse(StrictModel):
    publication: SchedulePublication
    already_published: bool = False


class ScheduleGenerationResponse(StrictModel):
    status: str
    run_id: str
    assignments: list[Assignment] = Field(default_factory=list)
    metrics: OptimizationMetrics | None = None
    violations: list[str] = Field(default_factory=list)
    objective_breakdown: ObjectiveBreakdown | None = None
    solver: SolverInfo
    explanation: list[str] = Field(default_factory=list)
    schedule_id: str | None = None
    current_schedule_id: str | None = None
    stored_as_current: bool = False
