"""Comparison and fixed demo API contracts."""

from datetime import date, datetime
from typing import Literal

from app.models.domain import DatedShift, Employee, StaffingRequirement, StrictModel
from app.models.schedule import CurrentSchedule
from app.optimizer.model import Assignment, OptimizationMetrics, SolverInfo


class DemoBusiness(StrictModel):
    id: str
    name: str
    location: str


class DemoDataset(StrictModel):
    business: DemoBusiness
    description: str
    horizon_days: int
    week_start: date
    week_end: date
    currency: str
    currency_symbol: str
    employees: list[Employee]
    shifts: list[DatedShift]
    requirements: list[StaffingRequirement]


class BaselineSchedule(StrictModel):
    status: Literal["baseline"] = "baseline"
    assignments: list[Assignment]
    shifts: list[DatedShift]
    employees: list[Employee]
    requirements: list[StaffingRequirement]
    metrics: OptimizationMetrics
    solver: SolverInfo
    explanation: list[str]


class ComparisonImprovements(StrictModel):
    cost_saved: float | None
    cost_saved_percent: float | None
    hours_change: float | None
    coverage_change: float | None
    extra_hours_change: float | None
    work_balance_change: float | None


class ScheduleComparison(StrictModel):
    id: str
    generated_at: datetime
    currency: str
    currency_symbol: str
    baseline: BaselineSchedule
    optimized: CurrentSchedule
    improvements: ComparisonImprovements
    summary: str


class ComparisonEnvelope(StrictModel):
    has_comparison: bool
    comparison: ScheduleComparison | None


class DemoResetResponse(StrictModel):
    reset: bool

