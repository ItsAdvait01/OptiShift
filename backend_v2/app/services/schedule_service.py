"""Workspace-owned schedule generation and current-schedule lifecycle."""

from __future__ import annotations

import hashlib
import json
import csv
from io import StringIO
from datetime import date, datetime, time, timezone
from uuid import uuid4

from app.core.context import get_workspace_id
from app.data.domain_repository import DomainRepository
from app.data.schedule_repository import ScheduleRepository
from app.data.leave_repository import LeaveRepository
from app.data.directive_repository import DirectiveRepository
from app.models.schedule import (
    CurrentSchedule,
    ScheduleEnvelope,
    ScheduleGenerationRequest,
    ScheduleGenerationResponse,
    ScheduleInputSnapshot,
    SchedulePublication,
    SchedulePublicationEnvelope,
    SchedulePublishResponse,
    ScheduleVersionSummary,
    ScheduleChange,
    ScheduleDiff,
    ScheduleDiffReference,
    ScheduleTaskImpact,
)
from app.models.copilot import TemporarySchedulingDirective
from app.core.errors import ResourceConflict
from app.optimizer.engine import optimize
from app.optimizer.model import OptimizationInput, OptimizationResult, SolverInfo


class ScheduleService:
    def __init__(
        self,
        domain_repository: DomainRepository,
        schedule_repository: ScheduleRepository,
        leave_repository: LeaveRepository,
        directive_repository: DirectiveRepository | None = None,
    ) -> None:
        self.domain_repository = domain_repository
        self.schedule_repository = schedule_repository
        self.leave_repository = leave_repository
        self.directive_repository = directive_repository

    def get_current(self) -> ScheduleEnvelope:
        schedule = self.schedule_repository.get_current()
        if schedule is None:
            return ScheduleEnvelope(has_schedule=False, schedule=None, is_stale=False)
        current_snapshot = self._build_snapshot(
            schedule.input_snapshot.start_date,
            schedule.input_snapshot.end_date,
        )
        return ScheduleEnvelope(
            has_schedule=True,
            schedule=schedule,
            is_stale=self._snapshot_hash(current_snapshot) != schedule.input_hash,
        )

    def publish(
        self,
        schedule_id: str,
        published_by_user_id: str | None,
        published_by_name: str,
    ) -> SchedulePublishResponse:
        current = self.get_current()
        if not current.has_schedule or current.schedule is None:
            raise ResourceConflict("There is no generated schedule to publish.")
        if current.is_stale:
            raise ResourceConflict("The current schedule is stale and must be rebuilt before publishing.")
        if current.schedule.id != schedule_id:
            raise ResourceConflict("Only the current generated schedule can be published.")
        return self.schedule_repository.publish_current(
            schedule_id, published_by_user_id, published_by_name
        )

    def get_published(self) -> SchedulePublicationEnvelope:
        return self.schedule_repository.get_published()

    def list_published_versions(self) -> list[ScheduleVersionSummary]:
        return self.schedule_repository.list_versions()

    def get_published_version(self, version_number: int) -> SchedulePublication:
        return self.schedule_repository.get_version(version_number)

    def export_published_csv(self) -> str:
        publication = self.get_published().publication
        if publication is None:
            raise ResourceConflict("There is no published schedule to export.")
        schedule = publication.schedule
        employees = {employee.id: employee for employee in schedule.employees}
        shifts = {shift.id: shift for shift in schedule.shifts}
        assignments_by_shift: dict[str, list[tuple[str, str]]] = {}
        for assignment in schedule.assignments:
            assignments_by_shift.setdefault(assignment.shift_id, []).append(
                (assignment.employee_id, assignment.assigned_date)
            )

        output = StringIO(newline="")
        writer = csv.writer(output)
        writer.writerow([
            "schedule_version", "schedule_id", "employee_id", "employee_name",
            "employee_role", "shift_id", "shift_name", "shift_date",
            "start_time", "end_time", "required_role",
        ])
        for shift in sorted(schedule.shifts, key=lambda item: (item.shift_date, item.start_time, item.id)):
            assignments = assignments_by_shift.get(shift.id) or [("", shift.shift_date.isoformat())]
            for employee_id, assigned_date in assignments:
                employee = employees.get(employee_id)
                writer.writerow([
                    publication.version.version,
                    schedule.id,
                    employee_id,
                    employee.name if employee else "",
                    employee.role if employee else "",
                    shift.id,
                    shift.name,
                    assigned_date,
                    shift.start_time.isoformat(),
                    shift.end_time.isoformat(),
                    shift.required_role or "",
                ])
        return output.getvalue()

    def _build_snapshot(
        self, start_date: date, end_date: date
    ) -> ScheduleInputSnapshot:
        employees = self.domain_repository.list_employees()
        shifts = [
            shift for shift in self.domain_repository.list_shifts()
            if start_date <= shift.shift_date <= end_date
        ]
        shift_ids = {shift.id for shift in shifts}
        requirements = [
            item for item in self.domain_repository.list_requirements()
            if item.shift_id in shift_ids
        ]
        leave_requests = self.leave_repository.approved_between(start_date, end_date)
        directives = (
            self.directive_repository.active_covering(start_date, end_date)
            if self.directive_repository is not None
            else []
        )
        rules = self._apply_directives(self.domain_repository.get_rules(), directives)
        return ScheduleInputSnapshot(
            workspace_id=get_workspace_id(),
            start_date=start_date,
            end_date=end_date,
            employees=employees,
            shifts=shifts,
            requirements=requirements,
            rules=rules,
            leave_requests=leave_requests,
            tasks=[
                task for task in self.domain_repository.list_tasks()
                if start_date <= task.task_date <= end_date
            ],
            temporary_directives=directives,
        )

    @staticmethod
    def _apply_directives(rules, directives: list[TemporarySchedulingDirective]):
        values = rules.model_dump()
        for directive in directives:
            if directive.directive_type == "allow_overtime":
                values["allow_overtime"] = bool(directive.value)
            elif directive.directive_type == "max_hours_per_day":
                values["max_hours_per_day"] = float(directive.value)
            elif directive.directive_type == "minimum_rest_hours":
                values["minimum_rest_hours"] = float(directive.value)
            elif directive.directive_type == "max_shifts_per_day":
                values["max_shifts_per_day"] = int(float(directive.value))
        return type(rules).model_validate(values)

    @staticmethod
    def _snapshot_hash(snapshot: ScheduleInputSnapshot) -> str:
        data = snapshot.model_dump(mode="json")
        # Preserve hashes from pre-B06 snapshots that had no leave field.
        if not data.get("leave_requests"):
            data.pop("leave_requests", None)
        snapshot_json = json.dumps(
            data, sort_keys=True, separators=(",", ":")
        )
        return hashlib.sha256(snapshot_json.encode("utf-8")).hexdigest()

    def generate(
        self, request: ScheduleGenerationRequest
    ) -> ScheduleGenerationResponse:
        snapshot = self._build_snapshot(request.start_date, request.end_date)
        employees = snapshot.employees
        shifts = snapshot.shifts
        requirements = snapshot.requirements
        rules = snapshot.rules
        input_hash = self._snapshot_hash(snapshot)
        generated_at = datetime.now(timezone.utc)
        run_id = f"schedule_{uuid4().hex[:16]}"

        if not shifts:
            outcome = OptimizationResult(
                status="error",
                violations=["No dated shifts were found for the requested schedule."],
                solver=SolverInfo(status="not_run"),
                explanation=["Add dated shifts and staffing requirements before generating a schedule."],
            )
        else:
            outcome = optimize(OptimizationInput(
                employees=employees,
                shifts=shifts,
                requirements=requirements,
                rules=rules,
                leave_requests=[item.model_dump() for item in snapshot.leave_requests],
            ))

        current_schedule = None
        if outcome.status == "optimal":
            current_schedule = CurrentSchedule(
                id=run_id,
                generated_at=generated_at,
                assignments=outcome.assignments,
                shifts=shifts,
                employees=employees,
                requirements=requirements,
                rules=rules,
                metrics=outcome.metrics,
                objective_breakdown=outcome.objective_breakdown,
                explanation=outcome.explanation,
                solver=outcome.solver,
                input_snapshot=snapshot,
                input_hash=input_hash,
            )

        self.schedule_repository.save_run(
            run_id=run_id,
            generated_at=generated_at.isoformat(),
            input_hash=input_hash,
            snapshot=snapshot,
            outcome=outcome,
            current_schedule=current_schedule,
        )
        latest = self.schedule_repository.get_current()
        return ScheduleGenerationResponse(
            **outcome.model_dump(),
            run_id=run_id,
            schedule_id=current_schedule.id if current_schedule else None,
            current_schedule_id=latest.id if latest else None,
            stored_as_current=current_schedule is not None,
        )

    def diff_current_against_published(self) -> ScheduleDiff:
        current = self.schedule_repository.get_current()
        published = self.schedule_repository.get_published()
        if current is None:
            raise ResourceConflict("There is no generated schedule to preview.")
        if not published.has_published or published.publication is None:
            raise ResourceConflict("There is no published schedule to compare against.")
        return self._diff(
            published.publication.schedule,
            current,
            self._reference_from_publication(published.publication),
            ScheduleDiffReference(
                version=None,
                label="Current draft",
                schedule_id=current.id,
                published_at=None,
                published_by_name=None,
            ),
        )

    def diff_version(self, version_number: int, against_version: int | None = None) -> ScheduleDiff:
        target = self.schedule_repository.get_version(version_number)
        if against_version is None:
            against_version = version_number - 1
        if against_version > 0:
            baseline_publication = self.schedule_repository.get_version(against_version)
            baseline = baseline_publication.schedule
            baseline_reference = self._reference_from_publication(baseline_publication)
        else:
            baseline = None
            baseline_reference = ScheduleDiffReference(
                version=None,
                label="Initial publication",
                schedule_id=None,
                published_at=None,
                published_by_name=None,
            )
        return self._diff(
            baseline,
            target.schedule,
            baseline_reference,
            self._reference_from_publication(target),
        )

    @staticmethod
    def _reference_from_publication(publication: SchedulePublication) -> ScheduleDiffReference:
        return ScheduleDiffReference(
            version=publication.version.version,
            label=f"Published v{publication.version.version}",
            schedule_id=publication.schedule.id,
            published_at=publication.version.published_at,
            published_by_name=publication.version.published_by_name,
        )

    def _diff(
        self,
        before: CurrentSchedule | None,
        after: CurrentSchedule,
        from_reference: ScheduleDiffReference,
        to_reference: ScheduleDiffReference,
    ) -> ScheduleDiff:
        before_shifts = {item.id: item for item in before.shifts} if before else {}
        after_shifts = {item.id: item for item in after.shifts}
        before_people = {item.id: item for item in before.employees} if before else {}
        after_people = {item.id: item for item in after.employees}
        before_assignments = self._assignments_by_slot(before)
        after_assignments = self._assignments_by_slot(after)
        changes: list[ScheduleChange] = []

        for slot in sorted(set(before_assignments) | set(after_assignments)):
            shift_id, assigned_date = slot
            old_ids = list(before_assignments.get(slot, []))
            new_ids = list(after_assignments.get(slot, []))
            shift_before = before_shifts.get(shift_id)
            shift_after = after_shifts.get(shift_id)
            shift = shift_after or shift_before
            if shift is None:
                continue
            unchanged_ids = sorted(set(old_ids) & set(new_ids))
            old_only = sorted(set(old_ids) - set(new_ids))
            new_only = sorted(set(new_ids) - set(old_ids))
            if self._shift_changed(shift_before, shift_after):
                for employee_id in unchanged_ids:
                    employee = after_people.get(employee_id) or before_people.get(employee_id)
                    changes.append(self._change(
                        "shift_changed", assigned_date, shift, employee, employee,
                        shift_before, shift_after,
                    ))
            replacement_count = min(len(old_only), len(new_only))
            for index in range(replacement_count):
                old_employee = before_people.get(old_only[index])
                new_employee = after_people.get(new_only[index])
                changes.append(self._change(
                    "employee_replaced",
                    assigned_date,
                    shift,
                    old_employee,
                    new_employee,
                    shift_before,
                    shift_after,
                ))
            for employee_id in old_only[replacement_count:]:
                changes.append(self._change(
                    "assignment_removed", assigned_date, shift,
                    before_people.get(employee_id), None, shift_before, shift_after,
                ))
            for employee_id in new_only[replacement_count:]:
                changes.append(self._change(
                    "assignment_added", assigned_date, shift,
                    None, after_people.get(employee_id), shift_before, shift_after,
                ))

        task_impacts = self._task_impacts(before, after, changes)
        metrics_before = before.metrics if before else None
        metrics_after = after.metrics
        labor_delta = self._metric_delta(metrics_before, metrics_after, "total_labor_cost")
        hours_delta = self._metric_delta(metrics_before, metrics_after, "total_hours")
        covered_delta = self._metric_delta(metrics_before, metrics_after, "shifts_staffed")
        summary = self._summary(changes, task_impacts, labor_delta, hours_delta, covered_delta)
        explanation = self._explanation(changes, task_impacts)
        return ScheduleDiff(
            from_reference=from_reference,
            to_reference=to_reference,
            changes=changes,
            task_impacts=task_impacts,
            metrics_before=metrics_before,
            metrics_after=metrics_after,
            labor_cost_delta=labor_delta,
            total_hours_delta=hours_delta,
            covered_shifts_delta=covered_delta,
            summary=summary,
            explanation=explanation,
            has_changes=bool(changes or task_impacts),
        )

    @staticmethod
    def _assignments_by_slot(schedule: CurrentSchedule | None) -> dict[tuple[str, date], list[str]]:
        result: dict[tuple[str, date], list[str]] = {}
        if schedule is None:
            return result
        for assignment in schedule.assignments:
            result.setdefault((assignment.shift_id, date.fromisoformat(assignment.assigned_date)), []).append(assignment.employee_id)
        for employee_ids in result.values():
            employee_ids.sort()
        return result

    @staticmethod
    def _shift_changed(before, after) -> bool:
        if before is None or after is None:
            return before != after
        return before.start_time != after.start_time or before.end_time != after.end_time or before.name != after.name

    @staticmethod
    def _change(change_type, assigned_date, shift, old_employee, new_employee, before_shift, after_shift):
        old_name = old_employee.name if old_employee else None
        new_name = new_employee.name if new_employee else None
        if change_type == "employee_replaced":
            explanation = f"{old_name or 'An employee'} was replaced by {new_name or 'another employee'} on {assigned_date.isoformat()}."
        elif change_type == "assignment_added":
            explanation = f"{new_name or 'An employee'} was added to {shift.name} on {assigned_date.isoformat()}."
        elif change_type == "assignment_removed":
            explanation = f"{old_name or 'An employee'} was removed from {shift.name} on {assigned_date.isoformat()}."
        else:
            explanation = f"{new_name or old_name or 'An employee'} has a changed shift window on {assigned_date.isoformat()}."
        return ScheduleChange(
            change_type=change_type,
            assigned_date=assigned_date,
            shift_id=shift.id,
            shift_name=shift.name,
            old_employee_id=old_employee.id if old_employee else None,
            old_employee_name=old_name,
            new_employee_id=new_employee.id if new_employee else None,
            new_employee_name=new_name,
            old_start_time=before_shift.start_time.isoformat() if before_shift else None,
            old_end_time=before_shift.end_time.isoformat() if before_shift else None,
            new_start_time=after_shift.start_time.isoformat() if after_shift else None,
            new_end_time=after_shift.end_time.isoformat() if after_shift else None,
            explanation=explanation,
        )

    @staticmethod
    def _metric_delta(before, after, field: str):
        if before is None or after is None:
            return None
        value = getattr(after, field) - getattr(before, field)
        return int(value) if field == "shifts_staffed" else value

    @staticmethod
    def _task_impacts(before, after, changes):
        tasks = {}
        for schedule in (before, after):
            if schedule:
                for task in schedule.input_snapshot.tasks:
                    tasks[task.id] = task
        before_shifts = {item.id: item for item in before.shifts} if before else {}
        after_shifts = {item.id: item for item in after.shifts}
        before_people = {item.id: item.name for item in before.employees} if before else {}
        after_people = {item.id: item.name for item in after.employees}
        impacts = []
        seen = set()
        for change in changes:
            employee_ids = {item for item in (change.old_employee_id, change.new_employee_id) if item}
            for task in tasks.values():
                if task.id in seen or task.task_date != change.assigned_date or task.employee_id not in employee_ids:
                    continue
                old_shift = before_shifts.get(change.shift_id)
                new_shift = after_shifts.get(change.shift_id)
                new_overlap = (
                    task.employee_id == change.new_employee_id
                    and new_shift is not None
                    and ScheduleService._overlaps(
                        task.start_time, task.end_time,
                        new_shift.start_time, new_shift.end_time,
                    )
                )
                if change.change_type in {"assignment_removed", "employee_replaced"} and task.employee_id == change.old_employee_id:
                    impact_type = "removed_shift_task"
                    requires_review = True
                    explanation = f"{task.title} remains assigned to {before_people.get(task.employee_id, task.employee_id)}, but that employee no longer owns this shift."
                elif new_overlap:
                    impact_type = "task_shift_overlap"
                    requires_review = True
                    explanation = f"{task.title} overlaps the new {change.shift_name} assignment and needs manager review."
                else:
                    impact_type = "affected_day_task"
                    requires_review = False
                    explanation = f"{task.title} is assigned to {after_people.get(task.employee_id, task.employee_id)} on the affected day; no time overlap was detected."
                impacts.append(ScheduleTaskImpact(
                    task_id=task.id, title=task.title, task_date=task.task_date,
                    start_time=task.start_time.isoformat(), end_time=task.end_time.isoformat(),
                    employee_id=task.employee_id,
                    employee_name=after_people.get(task.employee_id) or before_people.get(task.employee_id),
                    criticality=task.criticality, impact_type=impact_type,
                    requires_review=requires_review, explanation=explanation,
                ))
                seen.add(task.id)
        return impacts

    @staticmethod
    def _overlaps(first_start, first_end, second_start, second_end):
        first_start = first_start if isinstance(first_start, time) else time.fromisoformat(str(first_start))
        first_end = first_end if isinstance(first_end, time) else time.fromisoformat(str(first_end))
        second_start = second_start if isinstance(second_start, time) else time.fromisoformat(str(second_start))
        second_end = second_end if isinstance(second_end, time) else time.fromisoformat(str(second_end))
        return first_start < second_end and second_start < first_end

    @staticmethod
    def _summary(changes, task_impacts, labor_delta, hours_delta, covered_delta):
        summary = [f"{len(changes)} schedule change(s) detected."]
        if task_impacts:
            review_count = sum(item.requires_review for item in task_impacts)
            summary.append(f"{len(task_impacts)} task(s) are linked to affected employee-days; {review_count} require review.")
        if labor_delta is not None:
            summary.append(f"Labor cost changed by {labor_delta:+.2f}.")
        if hours_delta is not None:
            summary.append(f"Scheduled hours changed by {hours_delta:+.2f}.")
        if covered_delta is not None:
            summary.append(f"Covered shifts changed by {covered_delta:+d}.")
        return summary

    @staticmethod
    def _explanation(changes, task_impacts):
        explanation = [item.explanation for item in changes]
        explanation.extend(item.explanation for item in task_impacts if item.requires_review)
        return explanation or ["No assignment or task impact was detected between these schedule versions."]
