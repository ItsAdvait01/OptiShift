"""Independent feasibility checks for optimizer output."""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta

from app.optimizer.model import Assignment, OptimizationInput, duration_hours, interval
from app.optimizer.eligibility import leave_blocks_shift


def validate_assignments(
    data: OptimizationInput, assignments: list[Assignment]
) -> list[str]:
    employees = {employee.id: employee for employee in data.employees}
    shifts = {shift.id: shift for shift in data.shifts}
    requirements = {item.shift_id: item for item in data.requirements}
    violations: list[str] = []
    assigned_by_shift: dict[str, list[str]] = defaultdict(list)
    assigned_by_employee: dict[str, list[str]] = defaultdict(list)

    for assignment in assignments:
        employee = employees.get(assignment.employee_id)
        shift = shifts.get(assignment.shift_id)
        if employee is None or shift is None:
            violations.append("Assignment references an unknown employee or shift.")
            continue
        assigned_by_shift[shift.id].append(employee.id)
        assigned_by_employee[employee.id].append(shift.id)
        requirement = requirements.get(shift.id)
        required_skills = requirement.required_skills if requirement else []
        if employee.status != "active":
            violations.append(f"Inactive employee {employee.id} was assigned.")
        if any(item.employee_id == employee.id and item.status == "approved"
               and leave_blocks_shift(item, shift) for item in data.leave_requests):
            violations.append(f"Employee {employee.id} has approved leave during {shift.id}.")
        if shift.required_role and employee.role != shift.required_role:
            violations.append(f"Employee {employee.id} lacks required role for {shift.id}.")
        missing = set(required_skills) - set(employee.skills)
        if missing:
            violations.append(f"Employee {employee.id} lacks skills {sorted(missing)} for {shift.id}.")
        if employee.availability:
            weekday = shift.shift_date.weekday()
            available = any(
                window.day_of_week == weekday
                and window.start_time <= shift.start_time
                and shift.end_time > shift.start_time
                and window.end_time >= shift.end_time
                for window in employee.availability
            )
            if not available:
                violations.append(f"Employee {employee.id} is unavailable for {shift.id}.")
        if duration_hours(shift) > data.rules.max_hours_per_day + 1e-9:
            violations.append(f"Shift {shift.id} exceeds the daily hours limit.")

    for shift_id, requirement in requirements.items():
        assigned_employee_ids = assigned_by_shift[shift_id]
        if len(assigned_employee_ids) != requirement.min_employees:
            violations.append(f"Shift {shift_id} does not meet its exact staffing target.")
        for role, minimum in requirement.minimum_roles.items():
            role_count = sum(employees[item].role == role for item in assigned_employee_ids if item in employees)
            if role_count < minimum:
                violations.append(f"Shift {shift_id} has fewer than {minimum} employees in role '{role}'.")
        for skill, minimum in requirement.minimum_skills.items():
            skill_count = sum(skill in employees[item].skills for item in assigned_employee_ids if item in employees)
            if skill_count < minimum:
                violations.append(f"Shift {shift_id} has fewer than {minimum} employees with skill '{skill}'.")

    for employee_id, shift_ids in assigned_by_employee.items():
        employee = employees[employee_id]
        ordered = sorted((shifts[item] for item in shift_ids), key=lambda item: interval(item)[0])
        by_day: dict[str, int] = defaultdict(int)
        weekly: dict[str, float] = defaultdict(float)
        for shift in ordered:
            start, end = interval(shift)
            week = (shift.shift_date - timedelta(days=shift.shift_date.weekday())).isoformat()
            by_day[shift.shift_date.isoformat()] += 1
            weekly[week] += duration_hours(shift)
        if any(count > data.rules.max_shifts_per_day for count in by_day.values()):
            violations.append(f"Employee {employee_id} exceeds max shifts per day.")
        for week, hours in weekly.items():
            normal_cap = min(employee.max_weekly_hours, data.rules.default_max_weekly_hours)
            total_cap = min(employee.max_weekly_hours, normal_cap + (4 if data.rules.allow_overtime else 0))
            if hours > total_cap + 1e-9:
                violations.append(f"Employee {employee_id} exceeds weekly hours for week {week}.")
        for prior, following in zip(ordered, ordered[1:]):
            if interval(following)[0] - interval(prior)[1] < timedelta(hours=data.rules.minimum_rest_hours):
                violations.append(f"Employee {employee_id} has insufficient rest between shifts.")
    return violations
