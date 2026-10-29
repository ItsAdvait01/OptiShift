"""Deterministic, non-optimizing roster pass used as a comparison reference."""

from __future__ import annotations

from collections import defaultdict

from app.models.domain import DatedShift, Employee, SchedulingRules, StaffingRequirement
from app.models.comparison import BaselineSchedule
from app.models.leave import LeaveRequest
from app.optimizer.eligibility import employee_is_eligible
from app.optimizer.model import Assignment, OptimizationMetrics, SolverInfo, duration_hours, interval


def build_baseline(
    employees: list[Employee],
    shifts: list[DatedShift],
    requirements: list[StaffingRequirement],
    rules: SchedulingRules,
    leave_requests: list[LeaveRequest] | None = None,
) -> BaselineSchedule:
    """Assign each shift in chronological order using a stable first-fit roster pass.

    Unlike the MILP, this method does not search or revise prior choices. It may
    leave demand uncovered; every assignment it does make still respects the
    stored hard worker and hours constraints.
    """
    employee_by_id = {employee.id: employee for employee in employees}
    requirement_by_shift = {item.shift_id: item for item in requirements}
    shifts_by_employee: dict[str, list[DatedShift]] = defaultdict(list)
    assigned_by_shift: dict[str, list[str]] = defaultdict(list)
    assignments: list[Assignment] = []

    ordered_shifts = sorted(shifts, key=lambda shift: (interval(shift)[0], shift.id))
    for shift in ordered_shifts:
        requirement = requirement_by_shift.get(shift.id)
        if requirement is None:
            continue
        selected: list[str] = []
        remaining_roles = dict(requirement.minimum_roles)
        remaining_skills = dict(requirement.minimum_skills)
        candidates = [
            employee for employee in employees
            if employee_is_eligible(employee, shift, requirement, leave_requests)
            and _can_take(employee, shift, shifts_by_employee[employee.id], rules)
        ]
        candidates.sort(key=lambda employee: (employee.name.casefold(), employee.id))
        while len(selected) < requirement.min_employees and candidates:
            def coverage_score(employee: Employee) -> int:
                return sum(
                    remaining > 0 and employee.role == role
                    for role, remaining in remaining_roles.items()
                ) + sum(
                    remaining > 0 and skill in employee.skills
                    for skill, remaining in remaining_skills.items()
                )

            # Stable first-fit behavior, with mandatory role/skill needs taking precedence.
            candidates.sort(key=lambda employee: (-coverage_score(employee), employee.name.casefold(), employee.id))
            employee = candidates.pop(0)
            selected.append(employee.id)
            shifts_by_employee[employee.id].append(shift)
            for role in remaining_roles:
                if employee.role == role and remaining_roles[role] > 0:
                    remaining_roles[role] -= 1
            for skill in remaining_skills:
                if skill in employee.skills and remaining_skills[skill] > 0:
                    remaining_skills[skill] -= 1

        assigned_by_shift[shift.id] = selected
        assignments.extend(
            Assignment(
                employee_id=employee_id,
                shift_id=shift.id,
                assigned_date=shift.shift_date.isoformat(),
            )
            for employee_id in selected
        )

    employee_hours: dict[str, float] = {employee.id: 0.0 for employee in employees if employee.status == "active"}
    weekly_hours: dict[tuple[str, str], float] = defaultdict(float)
    total_cost = 0.0
    for assignment in assignments:
        shift = next(item for item in shifts if item.id == assignment.shift_id)
        employee = employee_by_id[assignment.employee_id]
        hours = duration_hours(shift)
        employee_hours[employee.id] += hours
        week_start = shift.shift_date.fromordinal(shift.shift_date.toordinal() - shift.shift_date.weekday()).isoformat()
        weekly_hours[(employee.id, week_start)] += hours
        total_cost += hours * employee.hourly_pay

    extra_hours = 0.0
    for (employee_id, _), hours in weekly_hours.items():
        normal_cap = min(employee_by_id[employee_id].max_weekly_hours, rules.default_max_weekly_hours)
        extra_hours += max(0.0, hours - normal_cap)

    staffed_count = 0
    for shift in shifts:
        requirement = requirement_by_shift.get(shift.id)
        if requirement is None:
            continue
        staff = [employee_by_id[item] for item in assigned_by_shift[shift.id]]
        role_counts_ok = all(
            sum(employee.role == role for employee in staff) >= minimum
            for role, minimum in requirement.minimum_roles.items()
        )
        skill_counts_ok = all(
            sum(skill in employee.skills for employee in staff) >= minimum
            for skill, minimum in requirement.minimum_skills.items()
        )
        if len(staff) >= requirement.min_employees and role_counts_ok and skill_counts_ok:
            staffed_count += 1

    active_hours = list(employee_hours.values())
    metrics = OptimizationMetrics(
        total_labor_cost=total_cost,
        total_hours=sum(employee_hours.values()),
        extra_hours_total=extra_hours,
        max_hours_per_employee=max(active_hours, default=0.0),
        min_hours_per_employee=min(active_hours, default=0.0),
        employee_hours=employee_hours,
        shifts_staffed=staffed_count,
        shifts_total=len(shifts),
    )
    return BaselineSchedule(
        assignments=assignments,
        shifts=shifts,
        employees=employees,
        requirements=requirements,
        metrics=metrics,
        solver=SolverInfo(solver="deterministic-manual-baseline", status="computed"),
        explanation=[
            "Built by a deterministic chronological first-fit pass; this is a manual-style reference, not an optimal result.",
            "Assignments respect active status, role/skill eligibility, recorded availability, daily limits, weekly caps, and minimum rest.",
            "The baseline does not revise earlier assignments when a later shift is difficult to cover.",
        ],
    )


def _can_take(
    employee: Employee,
    shift: DatedShift,
    already_assigned: list[DatedShift],
    rules: SchedulingRules,
) -> bool:
    start, end = interval(shift)
    if sum(item.shift_date == shift.shift_date for item in already_assigned) >= rules.max_shifts_per_day:
        return False
    if duration_hours(shift) > rules.max_hours_per_day:
        return False
    for prior in already_assigned:
        prior_start, prior_end = interval(prior)
        if start < prior_end and prior_start < end:
            return False
        if start >= prior_end and (start - prior_end).total_seconds() < rules.minimum_rest_hours * 3600:
            return False
        if prior_start >= end and (prior_start - end).total_seconds() < rules.minimum_rest_hours * 3600:
            return False
    week_start = shift.shift_date.fromordinal(shift.shift_date.toordinal() - shift.shift_date.weekday())
    week_hours = sum(
        duration_hours(item) for item in already_assigned
        if item.shift_date.fromordinal(item.shift_date.toordinal() - item.shift_date.weekday()) == week_start
    )
    normal_cap = min(employee.max_weekly_hours, rules.default_max_weekly_hours)
    total_cap = min(employee.max_weekly_hours, normal_cap + (4 if rules.allow_overtime else 0))
    return week_hours + duration_hours(shift) <= total_cap
