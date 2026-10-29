from datetime import date, time

from app.models.domain import (
    DatedShift,
    Employee,
    SchedulingRules,
    StaffingRequirement,
)
from app.optimizer.engine import optimize
from app.optimizer.model import Assignment, OptimizationInput
from app.optimizer.validation import validate_assignments


def employee(identifier: str, *, pay: float = 20, skills=None, role="Crew", availability=None) -> Employee:
    return Employee(
        id=identifier,
        name=identifier,
        role=role,
        skills=skills or [],
        hourly_pay=pay,
        max_weekly_hours=40,
        availability=availability or [],
        status="active",
    )


def shift(identifier: str, *, shift_date=date(2026, 10, 5), start=time(9), end=time(13), role=None, template_id=None) -> DatedShift:
    return DatedShift(
        id=identifier,
        template_id=template_id,
        name=identifier,
        shift_date=shift_date,
        start_time=start,
        end_time=end,
        required_role=role,
    )


def demand(shift_id: str, count=1, skills=None) -> StaffingRequirement:
    return StaffingRequirement(id=f"req_{shift_id}", shift_id=shift_id, min_employees=count, required_skills=skills or [])


def solve(employees, shifts, requirements, rules=None):
    return optimize(OptimizationInput(
        employees=employees, shifts=shifts, requirements=requirements,
        rules=rules or SchedulingRules(),
    ))


def test_selects_lowest_cost_eligible_worker_and_reports_metrics():
    result = solve(
        [employee("expensive", pay=30), employee("economical", pay=15)],
        [shift("s1")], [demand("s1")],
    )
    assert result.status == "optimal"
    assert [(item.employee_id, item.shift_id) for item in result.assignments] == [("economical", "s1")]
    assert result.metrics.total_labor_cost == 60
    assert result.metrics.total_hours == 4
    assert result.solver.status == "Optimal"


def test_enforces_role_skills_and_weekday_availability():
    from app.models.domain import AvailabilityWindow

    result = solve(
        [
            employee("wrong_role", role="Cashier"),
            employee("wrong_skill", skills=["cashier"]),
            employee("unavailable", availability=[AvailabilityWindow(day_of_week=1, start_time=time(0), end_time=time(23))]),
            employee("qualified", role="Barista", skills=["espresso"]),
        ],
        [shift("s1", role="Barista")], [demand("s1", skills=["espresso"])],
    )
    assert result.status == "optimal"
    assert [item.employee_id for item in result.assignments] == ["qualified"]


def test_enforces_minimum_role_and_skill_headcounts_from_rules_ui():
    result = solve(
        [
            employee("barista", role="Barista", skills=["espresso"]),
            employee("cashier", role="Cashier", skills=["pos"]),
            employee("general", role="Crew", skills=["pos"]),
        ],
        [shift("s1")],
        [StaffingRequirement(
            id="req_s1", shift_id="s1", min_employees=2, required_skills=[],
            minimum_roles={"Barista": 1, "Cashier": 1}, minimum_skills={"espresso": 1, "pos": 1},
        )],
        SchedulingRules(weights={"labor_cost": 0, "extra_hours": 0, "preference": 0, "balance": 0}),
    )
    assert result.status == "optimal"
    assert {item.employee_id for item in result.assignments} == {"barista", "cashier"}


def test_infeasible_minimum_role_headcount_is_explained():
    result = solve(
        [employee("barista", role="Barista")], [shift("s1")],
        [StaffingRequirement(
            id="req_s1", shift_id="s1", min_employees=1, required_skills=[],
            minimum_roles={"Cashier": 1},
        )],
    )
    assert result.status == "infeasible"
    assert "role 'Cashier'" in result.violations[0]


def test_inactive_workers_cannot_satisfy_staffing_and_reports_infeasible():
    inactive = employee("inactive")
    inactive.status = "inactive"
    result = solve([inactive], [shift("s1")], [demand("s1")])
    assert result.status == "infeasible"
    assert "only 0 are eligible" in result.violations[0]
    assert result.assignments == []


def test_daily_maximum_shift_count_is_enforced():
    result = solve(
        [employee("only")],
        [shift("s1", start=time(8), end=time(10)), shift("s2", start=time(12), end=time(14))],
        [demand("s1"), demand("s2")],
        SchedulingRules(max_hours_per_day=8, max_shifts_per_day=1, minimum_rest_hours=0),
    )
    assert result.status == "infeasible"


def test_minimum_rest_is_enforced_across_dated_shifts():
    result = solve(
        [employee("only")],
        [
            shift("s1", shift_date=date(2026, 10, 5), start=time(8), end=time(12)),
            shift("s2", shift_date=date(2026, 10, 5), start=time(20), end=time(23)),
        ],
        [demand("s1"), demand("s2")],
        SchedulingRules(max_hours_per_day=8, max_shifts_per_day=2, minimum_rest_hours=12),
    )
    assert result.status == "infeasible"


def test_weekly_hours_cap_is_enforced():
    result = solve(
        [employee("only", pay=0)],
        [shift(f"s{i}", shift_date=date(2026, 10, 5 + i), start=time(8), end=time(16)) for i in range(6)],
        [demand(f"s{i}") for i in range(6)],
        SchedulingRules(default_max_weekly_hours=40, max_hours_per_day=8, max_shifts_per_day=1),
    )
    assert result.status == "infeasible"


def test_overnight_shift_duration_and_weekly_hours_are_accounted_for():
    result = solve(
        [employee("night")],
        [shift("night_shift", start=time(22), end=time(6))],
        [demand("night_shift")],
        SchedulingRules(max_hours_per_day=8),
    )
    assert result.status == "optimal"
    assert result.metrics.total_hours == 8


def test_preferences_are_soft_and_weighted_only_when_enabled():
    from app.models.domain import AvailabilityWindow

    worker = employee("worker", skills=[])
    worker.availability = [AvailabilityWindow(
        day_of_week=0, start_time=time(0), end_time=time(23), preferred_shift_ids=["other_template"]
    )]
    result = solve(
        [worker], [shift("s1", template_id="not_preferred")], [demand("s1")],
        SchedulingRules(weights={"labor_cost": 0, "extra_hours": 0, "preference": 4, "balance": 0}),
    )
    assert result.status == "optimal"
    assert result.objective_breakdown.preference_penalty == 1
    assert result.objective_breakdown.preference_weighted == 4


def test_labor_cost_can_be_outweighed_by_preference_weight():
    from app.models.domain import AvailabilityWindow

    expensive_preferred = employee("preferred", pay=35)
    expensive_preferred.availability = [AvailabilityWindow(
        day_of_week=0, start_time=time(0), end_time=time(23), preferred_shift_ids=["morning"]
    )]
    cheap = employee("cheap", pay=10)
    cheap.availability = [AvailabilityWindow(
        day_of_week=0, start_time=time(0), end_time=time(23), preferred_shift_ids=["evening"]
    )]
    result = solve(
        [expensive_preferred, cheap],
        [shift("s1", template_id="morning")], [demand("s1")],
        SchedulingRules(weights={"labor_cost": 1, "extra_hours": 0, "preference": 200, "balance": 0}),
    )
    assert result.status == "optimal"
    assert [item.employee_id for item in result.assignments] == ["preferred"]


def test_preference_penalty_uses_the_matching_weekday_only():
    from app.models.domain import AvailabilityWindow

    worker = employee("worker", pay=0)
    worker.availability = [
        AvailabilityWindow(day_of_week=0, start_time=time(0), end_time=time(23), preferred_shift_ids=["morning"]),
        AvailabilityWindow(day_of_week=1, start_time=time(0), end_time=time(23), preferred_shift_ids=["evening"]),
    ]
    result = solve(
        [worker],
        [
            shift("mon", shift_date=date(2026, 10, 5), template_id="morning"),
            shift("tue", shift_date=date(2026, 10, 6), template_id="evening"),
        ],
        [demand("mon"), demand("tue")],
        SchedulingRules(max_hours_per_day=8, minimum_rest_hours=0, weights={
            "labor_cost": 0, "extra_hours": 0, "preference": 5, "balance": 0,
        }),
    )
    assert result.status == "optimal"
    assert result.objective_breakdown.preference_penalty == 0


def test_preference_breakdown_matches_penalty_for_nonpreferred_shift_on_that_weekday():
    from app.models.domain import AvailabilityWindow

    worker = employee("worker", pay=0)
    worker.availability = [
        AvailabilityWindow(day_of_week=0, start_time=time(0), end_time=time(23), preferred_shift_ids=["morning"]),
        AvailabilityWindow(day_of_week=1, start_time=time(0), end_time=time(23), preferred_shift_ids=["evening"]),
    ]
    result = solve(
        [worker],
        [
            shift("mon", shift_date=date(2026, 10, 5), template_id="evening"),
            shift("tue", shift_date=date(2026, 10, 6), template_id="evening"),
        ],
        [demand("mon"), demand("tue")],
        SchedulingRules(max_hours_per_day=8, minimum_rest_hours=0, weights={
            "labor_cost": 0, "extra_hours": 0, "preference": 5, "balance": 0,
        }),
    )
    assert result.status == "optimal"
    assert result.objective_breakdown.preference_penalty == 1
    assert result.objective_breakdown.preference_weighted == 5
    assert result.objective_breakdown.total_objective == 5


def test_overnight_shift_longer_than_daily_limit_is_infeasible():
    result = solve(
        [employee("night")], [shift("long_night", start=time(20), end=time(6))],
        [demand("long_night")], SchedulingRules(max_hours_per_day=8),
    )
    assert result.status == "infeasible"


def test_overtime_rule_allows_at_most_four_extra_hours_when_employee_cap_allows():
    result = solve(
        [employee("worker", pay=0)],
        [shift(f"s{i}", shift_date=date(2026, 10, 5 + i), start=time(8), end=(time(12) if i == 5 else time(16))) for i in range(6)],
        [demand(f"s{i}") for i in range(6)],
        SchedulingRules(default_max_weekly_hours=40, max_hours_per_day=8, max_shifts_per_day=1, allow_overtime=True),
    )
    assert result.status == "infeasible"  # employee.max_weekly_hours remains a hard ceiling


def test_extra_hours_objective_reports_hours_beyond_normal_weekly_cap():
    worker = employee("worker", pay=0)
    worker.max_weekly_hours = 44
    result = solve(
        [worker],
        [shift(f"s{i}", shift_date=date(2026, 10, 5 + i), start=time(8), end=(time(12) if i == 5 else time(16))) for i in range(6)],
        [demand(f"s{i}") for i in range(6)],
        SchedulingRules(default_max_weekly_hours=40, max_hours_per_day=8, max_shifts_per_day=1, allow_overtime=True),
    )
    assert result.status == "optimal"
    assert result.metrics.extra_hours_total == 4


def test_missing_requirement_returns_input_error_not_a_schedule():
    result = solve([employee("worker")], [shift("s1")], [])
    assert result.status == "error"
    assert "missing" in result.violations[0]
    assert result.assignments == []


def test_independent_validator_rejects_a_forged_assignment():
    data = OptimizationInput(
        employees=[employee("worker", role="Cashier")],
        shifts=[shift("s1", role="Barista")],
        requirements=[demand("s1")],
    )
    violations = validate_assignments(data, [Assignment(
        employee_id="worker", shift_id="s1", assigned_date="2026-10-05"
    )])
    assert any("lacks required role" in violation for violation in violations)
