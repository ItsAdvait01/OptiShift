"""Shared worker/shift qualification checks used by both baseline and MILP paths."""

from datetime import datetime, time, timedelta

from app.models.domain import DatedShift, Employee, StaffingRequirement
from app.optimizer.model import LeaveConstraint, interval


def employee_is_eligible(
    employee: Employee,
    shift: DatedShift,
    requirement: StaffingRequirement,
    leave_requests: list[LeaveConstraint] | None = None,
) -> bool:
    if employee.status != "active":
        return False
    if shift.required_role and employee.role != shift.required_role:
        return False
    if not set(requirement.required_skills).issubset(employee.skills):
        return False
    if any(
        leave.employee_id == employee.id and leave.status == "approved"
        and leave_blocks_shift(leave, shift)
        for leave in (leave_requests or [])
    ):
        return False
    if not employee.availability:
        return True
    return any(
        window.day_of_week == shift.shift_date.weekday()
        and window.start_time <= shift.start_time
        and shift.end_time > shift.start_time
        and window.end_time >= shift.end_time
        for window in employee.availability
    )


def leave_blocks_shift(leave: LeaveConstraint, shift: DatedShift) -> bool:
    """Check overlap with full-day or half-day leave; halves split at noon."""
    shift_start, shift_end = interval(shift)
    current = leave.start_date
    while current <= leave.end_date:
        day_start = datetime.combine(current, time.min)
        if leave.period == "full_day":
            leave_start, leave_end = day_start, day_start + timedelta(days=1)
        elif leave.period == "morning":
            leave_start, leave_end = day_start, day_start + timedelta(hours=12)
        else:
            leave_start, leave_end = day_start + timedelta(hours=12), day_start + timedelta(days=1)
        if shift_start < leave_end and leave_start < shift_end:
            return True
        current += timedelta(days=1)
    return False
