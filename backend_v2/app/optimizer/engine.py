"""MILP schedule assignment engine. This module has no API or persistence dependency."""

from __future__ import annotations

from collections import defaultdict
from time import monotonic

import pulp

from app.optimizer.model import (
    Assignment,
    ObjectiveBreakdown,
    OptimizationInput,
    OptimizationMetrics,
    OptimizationResult,
    SolverInfo,
    duration_hours,
    interval,
)
from app.optimizer.eligibility import employee_is_eligible
from app.optimizer.validation import validate_assignments


def _error(message: str, status: str = "input_error") -> OptimizationResult:
    return OptimizationResult(
        status="error",
        violations=[message],
        solver=SolverInfo(status=status),
        explanation=["Optimization stopped before producing a schedule."],
    )


def _has_preference_penalty(employee, shift) -> bool:
    preferred = {
        template_id
        for window in employee.availability
        if window.day_of_week == shift.shift_date.weekday()
        for template_id in window.preferred_shift_ids
    }
    return bool(preferred) and shift.template_id not in preferred


def optimize(data: OptimizationInput, *, time_limit_seconds: int = 30) -> OptimizationResult:
    """Find the lowest weighted-cost assignment satisfying all configured hard limits."""
    started = monotonic()
    employees = list(data.employees)
    shifts = list(data.shifts)
    active = [employee for employee in employees if employee.status == "active"]
    if len({item.id for item in employees}) != len(employees):
        return _error("Employee IDs must be unique.")
    if len({item.id for item in shifts}) != len(shifts):
        return _error("Shift IDs must be unique.")
    if len({item.shift_id for item in data.requirements}) != len(data.requirements):
        return _error("Only one staffing requirement may exist per shift.")
    shift_ids = {item.id for item in shifts}
    if any(item.shift_id not in shift_ids for item in data.requirements):
        return _error("A staffing requirement references an unknown shift.")
    requirement_by_shift = {item.shift_id: item for item in data.requirements}
    missing = sorted(shift_ids - requirement_by_shift.keys())
    if missing:
        return _error(f"Staffing requirements are missing for shifts: {', '.join(missing)}.")
    if not shifts:
        return OptimizationResult(
            status="optimal",
            metrics=OptimizationMetrics(
                total_labor_cost=0, total_hours=0, extra_hours_total=0,
                max_hours_per_employee=0, min_hours_per_employee=0,
                employee_hours={item.id: 0 for item in active}, shifts_staffed=0, shifts_total=0,
            ),
            objective_breakdown=ObjectiveBreakdown(
                labor_cost=0, labor_cost_weighted=0, extra_hours=0, extra_hours_weighted=0,
                preference_penalty=0, preference_weighted=0, balance_term=0,
                balance_weighted=0, total_objective=0,
            ),
            solver=SolverInfo(status="Optimal", solve_seconds=monotonic() - started),
            explanation=["No dated shifts were supplied; no assignments were required."],
        )

    # An assignment is considered only if the employee satisfies all hard shift qualifications.
    eligible: dict[str, list[str]] = defaultdict(list)
    shift_by_id = {item.id: item for item in shifts}
    employee_by_id = {item.id: item for item in employees}
    for shift in shifts:
        requirement = requirement_by_shift[shift.id]
        start, end = interval(shift)
        if (end - start).total_seconds() / 3600 > data.rules.max_hours_per_day + 1e-9:
            return OptimizationResult(
                status="infeasible", violations=[f"Shift {shift.id} exceeds the configured daily hours limit."],
                solver=SolverInfo(status="not_run"),
                explanation=["At least one shift is longer than the configured daily maximum."],
            )
        for employee in active:
            if employee_is_eligible(employee, shift, requirement, data.leave_requests):
                eligible[shift.id].append(employee.id)
        required_count = requirement.min_employees
        if required_count > len(eligible[shift.id]):
            return OptimizationResult(
                status="infeasible",
                violations=[f"Shift {shift.id} needs {required_count} qualified employees but only {len(eligible[shift.id])} are eligible."],
                solver=SolverInfo(status="not_run"),
                explanation=["At least one shift does not have enough active, qualified, available employees."],
            )

    problem = pulp.LpProblem("optishift_schedule", pulp.LpMinimize)
    assigned = {
        (employee.id, shift.id): pulp.LpVariable(f"assign_{i}_{j}", cat=pulp.LpBinary)
        for i, employee in enumerate(active)
        for j, shift in enumerate(shifts)
        if employee.id in eligible[shift.id]
    }

    for shift in shifts:
        problem += (
            pulp.lpSum(assigned.get((employee_id, shift.id), 0) for employee_id in eligible[shift.id])
            == requirement_by_shift[shift.id].min_employees,
            f"staffing_{shift.id}",
        )
        requirement = requirement_by_shift[shift.id]
        for role, count in requirement.minimum_roles.items():
            qualified = [
                employee_id for employee_id in eligible[shift.id]
                if employee_by_id[employee_id].role == role
            ]
            if count > len(qualified):
                return OptimizationResult(
                    status="infeasible",
                    violations=[f"Shift {shift.id} needs {count} employees in role '{role}' but only {len(qualified)} are eligible."],
                    solver=SolverInfo(status="not_run"),
                    explanation=["A minimum role headcount cannot be met by the active, qualified, available team."],
                )
            problem += (
                pulp.lpSum(assigned[(employee_id, shift.id)] for employee_id in qualified) >= count,
                f"minimum_role_{shift.id}_{len(problem.constraints)}",
            )
        for skill, count in requirement.minimum_skills.items():
            qualified = [
                employee_id for employee_id in eligible[shift.id]
                if skill in employee_by_id[employee_id].skills
            ]
            if count > len(qualified):
                return OptimizationResult(
                    status="infeasible",
                    violations=[f"Shift {shift.id} needs {count} employees with skill '{skill}' but only {len(qualified)} are eligible."],
                    solver=SolverInfo(status="not_run"),
                    explanation=["A minimum skill headcount cannot be met by the active, qualified, available team."],
                )
            problem += (
                pulp.lpSum(assigned[(employee_id, shift.id)] for employee_id in qualified) >= count,
                f"minimum_skill_{shift.id}_{len(problem.constraints)}",
            )

    # Prevent overlapping assignments, enforce per-day shift count, and minimum rest.
    for employee in active:
        employee_shifts = [shift for shift in shifts if (employee.id, shift.id) in assigned]
        for index, first in enumerate(employee_shifts):
            first_start, first_end = interval(first)
            for second in employee_shifts[index + 1:]:
                second_start, second_end = interval(second)
                overlaps = first_start < second_end and second_start < first_end
                insufficient_rest = (
                    second_start >= first_end
                    and (second_start - first_end).total_seconds() < data.rules.minimum_rest_hours * 3600
                ) or (
                    first_start >= second_end
                    and (first_start - second_end).total_seconds() < data.rules.minimum_rest_hours * 3600
                )
                if overlaps or insufficient_rest:
                    problem += assigned[(employee.id, first.id)] + assigned[(employee.id, second.id)] <= 1
        by_date: dict[str, list[str]] = defaultdict(list)
        by_week: dict[str, list[str]] = defaultdict(list)
        for shift in employee_shifts:
            by_date[shift.shift_date.isoformat()].append(shift.id)
            week_start = shift.shift_date.fromordinal(shift.shift_date.toordinal() - shift.shift_date.weekday()).isoformat()
            by_week[week_start].append(shift.id)
        for date, ids in by_date.items():
            problem += pulp.lpSum(assigned[(employee.id, item)] for item in ids) <= data.rules.max_shifts_per_day, f"daily_count_{employee.id}_{date}"
        for week, ids in by_week.items():
            normal_cap = min(employee.max_weekly_hours, data.rules.default_max_weekly_hours)
            total_cap = min(employee.max_weekly_hours, normal_cap + (4 if data.rules.allow_overtime else 0))
            problem += pulp.lpSum(assigned[(employee.id, item)] * duration_hours(shift_by_id[item]) for item in ids) <= total_cap, f"weekly_cap_{employee.id}_{week}"

    weights = data.rules.weights
    labor = pulp.lpSum(
        assigned[(employee.id, shift.id)] * duration_hours(shift) * employee.hourly_pay
        for employee in active for shift in shifts if (employee.id, shift.id) in assigned
    )
    extra_vars: dict[tuple[str, str], pulp.LpVariable] = {}
    for employee in active:
        employee_shifts = [shift for shift in shifts if (employee.id, shift.id) in assigned]
        weeks: dict[str, list[str]] = defaultdict(list)
        for shift in employee_shifts:
            key = shift.shift_date.fromordinal(shift.shift_date.toordinal() - shift.shift_date.weekday()).isoformat()
            weeks[key].append(shift.id)
        for week, ids in weeks.items():
            extra = pulp.LpVariable(f"extra_{employee.id}_{week}", lowBound=0)
            extra_vars[(employee.id, week)] = extra
            normal_cap = min(employee.max_weekly_hours, data.rules.default_max_weekly_hours)
            hours = pulp.lpSum(assigned[(employee.id, item)] * duration_hours(shift_by_id[item]) for item in ids)
            problem += extra >= hours - normal_cap, f"extra_definition_{employee.id}_{week}"

    # Preferences are soft: when enabled, assigning away from a stated template preference incurs one penalty.
    preference_terms = []
    if data.rules.honor_preferences and weights.preference > 0:
        for employee in active:
            for shift in shifts:
                variable = assigned.get((employee.id, shift.id))
                if variable is not None and _has_preference_penalty(employee, shift):
                    preference_terms.append(variable)
    preference = pulp.lpSum(preference_terms)

    # Linear absolute deviation from the average required workload is a transparent fairness proxy.
    balance_vars = []
    total_required_hours = sum(
        requirement_by_shift[shift.id].min_employees * duration_hours(shift) for shift in shifts
    )
    target = total_required_hours / max(1, len(active))
    for employee in active:
        hours = pulp.lpSum(
            assigned[(employee.id, shift.id)] * duration_hours(shift)
            for shift in shifts if (employee.id, shift.id) in assigned
        )
        above = pulp.LpVariable(f"balance_above_{employee.id}", lowBound=0)
        below = pulp.LpVariable(f"balance_below_{employee.id}", lowBound=0)
        problem += hours - target == above - below, f"balance_deviation_{employee.id}"
        balance_vars.append(above + below)

    extra_total = pulp.lpSum(extra_vars.values())
    balance = pulp.lpSum(balance_vars)
    problem += (
        weights.labor_cost * labor
        + weights.extra_hours * extra_total
        + weights.preference * preference
        + weights.balance * balance
    )

    solver = pulp.PULP_CBC_CMD(msg=False, timeLimit=max(1, time_limit_seconds))
    try:
        status_code = problem.solve(solver)
    except Exception as exc:  # solver unavailable or execution failure
        return _error(f"Solver could not complete: {type(exc).__name__}.", "solver_error")
    solver_status = pulp.LpStatus.get(status_code, "Unknown")
    elapsed = monotonic() - started
    if solver_status == "Infeasible":
        return OptimizationResult(
            status="infeasible", violations=["No assignment satisfies the configured hard scheduling constraints."],
            solver=SolverInfo(status=solver_status, solve_seconds=elapsed),
            explanation=["The engine found no feasible schedule for the supplied workspace inputs and rules."],
        )
    if solver_status != "Optimal":
        return _error(f"Solver ended with status {solver_status}.", solver_status.lower())

    assignments = [
        Assignment(employee_id=employee_id, shift_id=shift_id, assigned_date=shift_by_id[shift_id].shift_date.isoformat())
        for (employee_id, shift_id), variable in assigned.items()
        if variable.value() is not None and variable.value() > 0.5
    ]
    violations = validate_assignments(data, assignments)
    if violations:
        return OptimizationResult(
            status="error", violations=violations,
            solver=SolverInfo(status="post_validation_failed", solve_seconds=elapsed),
            explanation=["The independent post-solve validator rejected the proposed assignments."],
        )

    hours_by_employee = {employee.id: 0.0 for employee in active}
    cost = 0.0
    for assignment in assignments:
        shift = shift_by_id[assignment.shift_id]
        employee = employee_by_id[assignment.employee_id]
        hours = duration_hours(shift)
        hours_by_employee[employee.id] += hours
        cost += hours * employee.hourly_pay
    hours_by_employee_week: dict[tuple[str, str], float] = defaultdict(float)
    for assignment in assignments:
        shift = shift_by_id[assignment.shift_id]
        week = shift.shift_date.fromordinal(shift.shift_date.toordinal() - shift.shift_date.weekday()).isoformat()
        hours_by_employee_week[(assignment.employee_id, week)] += duration_hours(shift)
    extra_value = sum(
        max(0.0, hours - min(employee_by_id[employee_id].max_weekly_hours, data.rules.default_max_weekly_hours))
        for (employee_id, _), hours in hours_by_employee_week.items()
    )
    # The reported balance term matches the optimized absolute-deviation proxy.
    balance_value = sum(abs(hours - target) for hours in hours_by_employee.values())
    preference_value = sum(
        1 for assignment in assignments
        if data.rules.honor_preferences
        and weights.preference > 0
        and _has_preference_penalty(
            employee_by_id[assignment.employee_id], shift_by_id[assignment.shift_id]
        )
    )
    objective = ObjectiveBreakdown(
        labor_cost=cost,
        labor_cost_weighted=weights.labor_cost * cost,
        extra_hours=extra_value,
        extra_hours_weighted=weights.extra_hours * extra_value,
        preference_penalty=preference_value,
        preference_weighted=weights.preference * preference_value,
        balance_term=balance_value,
        balance_weighted=weights.balance * balance_value,
        total_objective=pulp.value(problem.objective) or 0.0,
    )
    metrics = OptimizationMetrics(
        total_labor_cost=cost,
        total_hours=sum(hours_by_employee.values()),
        extra_hours_total=extra_value,
        max_hours_per_employee=max(hours_by_employee.values(), default=0.0),
        min_hours_per_employee=min(hours_by_employee.values(), default=0.0),
        employee_hours=hours_by_employee,
        shifts_staffed=sum(
            len([item for item in assignments if item.shift_id == shift.id])
            >= requirement_by_shift[shift.id].min_employees
            for shift in shifts
        ),
        shifts_total=len(shifts),
    )
    explanation = [
        "All dated shifts met their minimum staffing targets.",
        "Assignments satisfy active status, role/skill eligibility, availability, daily/weekly limits, and minimum rest.",
        "Workload balance, stated shift preferences, and labor cost were weighted using the saved workspace rules.",
    ]
    return OptimizationResult(
        status="optimal", assignments=assignments, metrics=metrics,
        objective_breakdown=objective,
        solver=SolverInfo(status=solver_status, solve_seconds=elapsed), explanation=explanation,
    )
