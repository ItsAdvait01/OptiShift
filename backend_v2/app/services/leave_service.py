"""Leave lifecycle, evidence-based impact analysis, and re-optimization diff."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta

from app.core.errors import InvalidReference, ResourceConflict, ResourceNotFound
from app.data.domain_repository import DomainRepository
from app.data.leave_repository import LeaveRepository
from app.data.schedule_repository import ScheduleRepository
from app.data.directive_repository import DirectiveRepository
from app.models.domain import DatedShift, Employee, StaffingRequirement, Task
from app.models.leave import (
    AssignmentChange,
    ImpactedShift,
    ImpactedTask,
    LeaveDecision,
    LeaveActor,
    LeaveImpact,
    LeaveRequest,
    LeaveRequestCreate,
    ReoptimizationDiff,
    ReplacementCandidate,
)
from app.models.schedule import ScheduleGenerationRequest
from app.optimizer.eligibility import employee_is_eligible, leave_blocks_shift
from app.optimizer.model import duration_hours, interval
from app.services.schedule_service import ScheduleService


class LeaveService:
    def __init__(self, domain: DomainRepository, leaves: LeaveRepository,
                 schedules: ScheduleRepository,
                 directives: DirectiveRepository | None = None) -> None:
        self.domain, self.leaves, self.schedules, self.directives = domain, leaves, schedules, directives

    def list(self) -> list[LeaveRequest]:
        return self.leaves.list()

    def get(self, leave_id: str) -> LeaveRequest:
        item = self.leaves.get(leave_id)
        if item is None:
            raise ResourceNotFound(f"Leave request '{leave_id}' was not found.")
        return item

    def create(
        self,
        payload: LeaveRequestCreate,
        submitted_by: LeaveActor | None = None,
    ) -> LeaveRequest:
        if self.domain.get_employee(payload.employee_id) is None:
            raise InvalidReference("Leave request references an unknown employee.")
        return self.leaves.create(payload, submitted_by=submitted_by)

    def decide(self, leave_id: str, decision: LeaveDecision, approved: bool) -> LeaveRequest:
        self.get(leave_id)
        result = self.leaves.transition(leave_id, "approved" if approved else "rejected", decision.note)
        if result is None:
            raise ResourceNotFound(f"Leave request '{leave_id}' was not found.")
        return result

    def impact(self, leave_id: str) -> LeaveImpact:
        leave = self.get(leave_id)
        current = self.schedules.get_current()
        shifts = [item for item in self.domain.list_shifts()
                  if leave.start_date <= item.shift_date <= leave.end_date]
        employees = {item.id: item for item in self.domain.list_employees()}
        requirements = {item.shift_id: item for item in self.domain.list_requirements()}
        rules = self.domain.get_rules()
        assignments_by_shift: dict[str, list[str]] = {}
        assignments_by_employee: dict[str, list[str]] = {}
        if current:
            for assignment in current.assignments:
                assignments_by_shift.setdefault(assignment.shift_id, []).append(assignment.employee_id)
                assignments_by_employee.setdefault(assignment.employee_id, []).append(assignment.shift_id)
        approved = [item for item in self.leaves.approved_between(leave.start_date, leave.end_date)
                    if item.id != leave.id]
        if leave.status == "approved":
            approved.append(leave)
        impacted: list[ImpactedShift] = []
        for shift in shifts:
            assigned = assignments_by_shift.get(shift.id, [])
            if leave.employee_id not in assigned or not leave_blocks_shift(leave, shift):
                continue
            requirement = requirements.get(shift.id)
            if requirement is None:
                continue
            candidates = self._replacement_candidates(
                shift, leave.employee_id, requirement, employees, assigned,
                assignments_by_employee, shifts, rules, approved,
            )
            impacted.append(ImpactedShift(
                shift_id=shift.id, shift_name=shift.name, shift_date=shift.shift_date,
                affected_assignment_count=assigned.count(leave.employee_id),
                required_staffing=requirement.min_employees,
                current_staffing=len(assigned), candidates=candidates,
            ))

        tasks = [task for task in self.domain.list_tasks()
                 if task.employee_id == leave.employee_id and self._task_impacted(task, leave)]
        no_candidate = any(not any(item.qualified for item in shift.candidates) for shift in impacted)
        risk = "high" if no_candidate else ("medium" if impacted else ("low" if tasks else "none"))
        explanation = []
        if current is None:
            explanation.append("No current schedule exists, so no scheduled assignments can be assessed yet.")
        elif not impacted:
            explanation.append("The current schedule has no assignments for this employee during the requested leave period.")
        else:
            explanation.append(f"Found {len(impacted)} scheduled shift(s) assigned to this employee during the requested period.")
            explanation.append("Replacement candidates are screened for active status, role/skill eligibility, availability, approved leave, schedule conflicts, rest, and weekly limits.")
        if no_candidate:
            explanation.append("At least one affected shift has no currently eligible replacement; approval may leave a coverage gap.")
        elif impacted:
            explanation.append("At least one qualified replacement is available for each affected shift; run re-optimization after approval to confirm the complete schedule.")
        return LeaveImpact(
            leave=leave, impacted_shifts=impacted,
            impacted_tasks=[ImpactedTask(task_id=item.id, title=item.title,
                                         task_date=item.task_date, criticality=item.criticality)
                            for item in tasks],
            risk_level=risk, explanation=explanation,
        )

    def reoptimize(self) -> ReoptimizationDiff:
        before = self.schedules.get_current()
        if before is None:
            raise ResourceConflict("A current schedule is required before re-optimization.")
        result = ScheduleService(self.domain, self.schedules, self.leaves, self.directives).generate(
            ScheduleGenerationRequest(
                start_date=before.input_snapshot.start_date,
                end_date=before.input_snapshot.end_date,
            )
        )
        if result.status != "optimal" or not result.stored_as_current:
            return ReoptimizationDiff(
                status=result.status, stored_as_current=False,
                before_schedule_id=before.id, after_schedule_id=None,
                assignments_added=[], assignments_removed=[],
                metrics_before=before.metrics, metrics_after=None,
                violations=result.violations, explanation=result.explanation,
            )
        after = self.schedules.get_current()
        old_assignments = {_assignment_key(item) for item in before.assignments}
        new_assignments = {_assignment_key(item) for item in result.assignments}
        return ReoptimizationDiff(
            status="optimal", stored_as_current=True, before_schedule_id=before.id,
            after_schedule_id=result.schedule_id,
            assignments_added=[AssignmentChange(employee_id=key[0], shift_id=key[1], assigned_date=key[2])
                               for key in sorted(new_assignments - old_assignments)],
            assignments_removed=[AssignmentChange(employee_id=key[0], shift_id=key[1], assigned_date=key[2])
                                 for key in sorted(old_assignments - new_assignments)],
            metrics_before=before.metrics, metrics_after=after.metrics,
            violations=[], explanation=result.explanation,
        )

    def _replacement_candidates(self, shift: DatedShift, leave_employee_id: str,
                                requirement: StaffingRequirement,
                                employees: dict[str, Employee], assigned: list[str],
                                assignments_by_employee: dict[str, list[str]],
                                shifts: list[DatedShift], rules,
                                approved: list[LeaveRequest]) -> list[ReplacementCandidate]:
        existing = [item for item in assigned if item != leave_employee_id]
        duration = duration_hours(shift)
        week_start = shift.shift_date - timedelta(days=shift.shift_date.weekday())
        all_shifts = {item.id: item for item in shifts}
        output = []
        for employee in sorted(employees.values(), key=lambda item: (item.name.casefold(), item.id)):
            if employee.id == leave_employee_id or employee.id in existing:
                continue
            qualified = employee_is_eligible(employee, shift, requirement, approved)
            blocked_reason = None
            present_workers = [employees[item] for item in existing if item in employees]
            projected_workers = present_workers + [employee]
            prior = [all_shifts[item] for item in assignments_by_employee.get(employee.id, []) if item in all_shifts]
            if not qualified:
                blocked_reason = "Not active, available, or qualified for the shift requirements."
            elif len(projected_workers) < requirement.min_employees or any(
                sum(worker.role == role for worker in projected_workers) < minimum
                for role, minimum in requirement.minimum_roles.items()
            ) or any(
                sum(skill in worker.skills for worker in projected_workers) < minimum
                for skill, minimum in requirement.minimum_skills.items()
            ):
                qualified = False
                blocked_reason = "Would not satisfy the shift's minimum staffing, role, or skill counts."
            elif any(not _rest_compatible(shift, item, rules.minimum_rest_hours) for item in prior):
                qualified = False
                blocked_reason = "Conflicts with an existing assignment or minimum-rest rule."
            same_day = [item for item in prior if item.shift_date == shift.shift_date]
            if qualified and len(same_day) >= rules.max_shifts_per_day:
                qualified = False
                blocked_reason = "Would exceed the daily shift limit."
            weekly = sum(duration_hours(item) for item in prior
                         if item.shift_date - timedelta(days=item.shift_date.weekday()) == week_start)
            standard_cap = min(employee.max_weekly_hours, rules.default_max_weekly_hours)
            hard_cap = min(employee.max_weekly_hours, standard_cap + (4 if rules.allow_overtime else 0))
            if qualified and weekly + duration > hard_cap:
                qualified = False
                blocked_reason = "Would exceed the weekly hours limit."
            required_skills = set(requirement.required_skills) | set(requirement.minimum_skills)
            matched = len(required_skills & set(employee.skills))
            percent = 100.0 if not required_skills else matched * 100.0 / len(required_skills)
            output.append(ReplacementCandidate(
                employee_id=employee.id, employee_name=employee.name,
                qualified=qualified, skills_match_percent=percent,
                projected_weekly_hours=weekly + duration,
                projected_weekly_cap=standard_cap, blocked_reason=blocked_reason,
            ))
        return output

    @staticmethod
    def _task_impacted(task: Task, leave: LeaveRequest) -> bool:
        if not leave.start_date <= task.task_date <= leave.end_date:
            return False
        if leave.period == "full_day":
            return True
        start = task.start_time
        end = task.end_time
        if leave.period == "morning":
            return start < time(12) and end > time.min
        return end > time(12) and start < time.max


def _rest_compatible(first: DatedShift, second: DatedShift, minimum_rest_hours: float) -> bool:
    first_start, first_end = interval(first)
    second_start, second_end = interval(second)
    if first_start < second_end and second_start < first_end:
        return False
    if first_start >= second_end:
        gap = first_start - second_end
    elif second_start >= first_end:
        gap = second_start - first_end
    else:
        return False
    return gap.total_seconds() >= minimum_rest_hours * 3600


def _assignment_key(assignment) -> tuple[str, str, str]:
    return assignment.employee_id, assignment.shift_id, assignment.assigned_date
