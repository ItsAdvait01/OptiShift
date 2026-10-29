"""Employee self-service contracts.

These responses intentionally expose only the linked employee's own data.
"""

from __future__ import annotations

from datetime import date, datetime

from pydantic import Field, model_validator

from app.models.domain import AvailabilityWindow, DatedShift, Employee, StrictModel
from app.models.leave import LeaveCategory, LeavePeriod, LeaveRequest
from app.optimizer.model import Assignment


class EmployeeAvailabilityUpdate(StrictModel):
    availability: list[AvailabilityWindow] = Field(default_factory=list)


class SelfLeaveRequestCreate(StrictModel):
    start_date: date
    end_date: date
    period: LeavePeriod = "full_day"
    category: LeaveCategory
    reason: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def validate_dates(self) -> "SelfLeaveRequestCreate":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        return self


class EmployeeScheduleView(StrictModel):
    has_schedule: bool
    is_stale: bool
    employee_id: str
    schedule_id: str | None
    generated_at: datetime | None
    assignments: list[Assignment]
    shifts: list[DatedShift]
    publication_version: int | None = None
    published_at: datetime | None = None


class EmployeeSelfServiceView(StrictModel):
    employee: Employee
    schedule: EmployeeScheduleView
    leave_requests: list[LeaveRequest]
