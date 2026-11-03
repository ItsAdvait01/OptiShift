"""Baseline construction and signed comparison calculations."""

from datetime import datetime, timezone
from uuid import uuid4

from app.core.errors import ResourceConflict
from app.data.comparison_repository import ComparisonRepository
from app.data.domain_repository import DomainRepository
from app.data.schedule_repository import ScheduleRepository
from app.data.leave_repository import LeaveRepository
from app.data.workspace_repository import WorkspaceRepository
from app.data.directive_repository import DirectiveRepository
from app.core.context import get_workspace_id
from app.demo.fixture import DEMO_ID, demo_snapshot, get_demo_dataset
from app.models.comparison import ComparisonEnvelope, DemoDataset, ScheduleComparison
from app.models.schedule import CurrentSchedule
from app.optimizer.baseline import build_baseline
from app.optimizer.engine import optimize
from app.optimizer.model import OptimizationInput
from app.services.schedule_service import ScheduleService


class ComparisonService:
    def __init__(self, comparisons: ComparisonRepository, domain: DomainRepository,
                 schedules: ScheduleRepository, workspace: WorkspaceRepository,
                 leaves: LeaveRepository,
                 directives: DirectiveRepository | None = None) -> None:
        self.comparisons, self.domain, self.schedules, self.workspace, self.leaves, self.directives = comparisons, domain, schedules, workspace, leaves, directives

    def get_workspace_comparison(self) -> ComparisonEnvelope:
        current = ScheduleService(self.domain, self.schedules, self.leaves, self.directives).get_current()
        value = self.comparisons.get("workspace", get_workspace_id())
        if not current.has_schedule or current.is_stale or not value or value.optimized.id != current.schedule.id:
            return ComparisonEnvelope(has_comparison=False, comparison=None)
        return ComparisonEnvelope(has_comparison=True, comparison=value)

    def create_workspace_comparison(self) -> ComparisonEnvelope:
        current = ScheduleService(self.domain, self.schedules, self.leaves, self.directives).get_current()
        if not current.has_schedule or current.is_stale:
            raise ResourceConflict("A current, non-stale optimized schedule is required for comparison.")
        schedule = current.schedule
        snapshot = schedule.input_snapshot
        baseline = build_baseline(snapshot.employees, snapshot.shifts, snapshot.requirements, snapshot.rules, snapshot.leave_requests)
        comparison = make_comparison(baseline, schedule, self.workspace.get().currency)
        self.comparisons.save("workspace", get_workspace_id(), comparison)
        return ComparisonEnvelope(has_comparison=True, comparison=comparison)

    def get_demo_dataset(self) -> DemoDataset:
        return get_demo_dataset()

    def get_demo_comparison(self) -> ComparisonEnvelope:
        value = self.comparisons.get("demo", DEMO_ID)
        return ComparisonEnvelope(has_comparison=value is not None, comparison=value)

    def run_demo(self) -> ComparisonEnvelope:
        snapshot = demo_snapshot()
        outcome = optimize(OptimizationInput(
            employees=snapshot.employees, shifts=snapshot.shifts,
            requirements=snapshot.requirements, rules=snapshot.rules,
        ))
        if outcome.status != "optimal" or outcome.metrics is None or outcome.objective_breakdown is None:
            raise ResourceConflict("The demo scenario could not be optimized: " + "; ".join(outcome.explanation or outcome.violations))
        baseline = build_baseline(snapshot.employees, snapshot.shifts, snapshot.requirements, snapshot.rules)
        optimized = CurrentSchedule(
            id=f"demo-schedule-{uuid4().hex[:16]}", generated_at=datetime.now(timezone.utc),
            assignments=outcome.assignments, shifts=snapshot.shifts, employees=snapshot.employees,
            requirements=snapshot.requirements, rules=snapshot.rules, metrics=outcome.metrics,
            objective_breakdown=outcome.objective_breakdown, explanation=outcome.explanation,
            solver=outcome.solver, input_snapshot=snapshot,
            input_hash=ScheduleService._snapshot_hash(snapshot),
        )
        comparison = make_comparison(baseline, optimized, "INR")
        self.comparisons.save("demo", DEMO_ID, comparison)
        return ComparisonEnvelope(has_comparison=True, comparison=comparison)

    def reset_demo(self) -> bool:
        self.comparisons.delete_demo()
        return True


def make_comparison(baseline, optimized: CurrentSchedule, currency: str) -> ScheduleComparison:
    base = baseline.metrics
    after = optimized.metrics
    saved = base.total_labor_cost - after.total_labor_cost
    base_coverage = 100 * base.shifts_staffed / base.shifts_total if base.shifts_total else 0.0
    after_coverage = 100 * after.shifts_staffed / after.shifts_total if after.shifts_total else 0.0
    base_balance = base.max_hours_per_employee - base.min_hours_per_employee
    after_balance = after.max_hours_per_employee - after.min_hours_per_employee
    symbol = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£"}.get(currency, currency + " ")
    return ScheduleComparison(
        id=f"comparison-{uuid4().hex[:16]}", generated_at=datetime.now(timezone.utc),
        currency=currency, currency_symbol=symbol, baseline=baseline, optimized=optimized,
        improvements={
            "cost_saved": saved,
            "cost_saved_percent": saved / base.total_labor_cost * 100 if base.total_labor_cost else None,
            "hours_change": after.total_hours - base.total_hours,
            "coverage_change": after_coverage - base_coverage,
            "extra_hours_change": after.extra_hours_total - base.extra_hours_total,
            "work_balance_change": after_balance - base_balance,
        },
        summary=(f"The optimized schedule costs {abs(saved):.2f} {currency} {'less' if saved >= 0 else 'more'} than the deterministic baseline "
                 f"and changes coverage by {after_coverage - base_coverage:+.1f} percentage points."),
    )
