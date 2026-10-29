"""Typed input/output contracts and schedule arithmetic."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.domain import DatedShift, Employee, SchedulingRules, StaffingRequirement


class LeaveConstraint(BaseModel):
    employee_id: str
    start_date: date
    end_date: date
    period: Literal["full_day", "morning", "evening"]
    status: Literal["pending", "approved", "rejected"]


class OptimizationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    employees: list[Employee]
    shifts: list[DatedShift]
    requirements: list[StaffingRequirement]
    rules: SchedulingRules = Field(default_factory=SchedulingRules)
    leave_requests: list[LeaveConstraint] = Field(default_factory=list)


class Assignment(BaseModel):
    employee_id: str
    shift_id: str
    assigned_date: str


class OptimizationMetrics(BaseModel):
    total_labor_cost: float
    total_hours: float
    extra_hours_total: float
    max_hours_per_employee: float
    min_hours_per_employee: float
    employee_hours: dict[str, float]
    shifts_staffed: int
    shifts_total: int


class ObjectiveBreakdown(BaseModel):
    labor_cost: float
    labor_cost_weighted: float
    extra_hours: float
    extra_hours_weighted: float
    preference_penalty: float
    preference_weighted: float
    balance_term: float
    balance_weighted: float
    total_objective: float


class SolverInfo(BaseModel):
    solver: str = "PuLP/CBC"
    status: str
    solve_seconds: float | None = None


class OptimizationResult(BaseModel):
    status: Literal["optimal", "infeasible", "error"]
    assignments: list[Assignment] = Field(default_factory=list)
    metrics: OptimizationMetrics | None = None
    violations: list[str] = Field(default_factory=list)
    objective_breakdown: ObjectiveBreakdown | None = None
    solver: SolverInfo
    explanation: list[str] = Field(default_factory=list)


def interval(shift: DatedShift) -> tuple[datetime, datetime]:
    """Return the real interval, rolling an end at/before start into tomorrow."""
    start = datetime.combine(shift.shift_date, shift.start_time)
    end = datetime.combine(shift.shift_date, shift.end_time)
    if end <= start:
        end += timedelta(days=1)
    return start, end


def duration_hours(shift: DatedShift) -> float:
    start, end = interval(shift)
    return (end - start).total_seconds() / 3600
