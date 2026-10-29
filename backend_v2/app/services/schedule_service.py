"""Workspace-owned schedule generation and current-schedule lifecycle."""

from __future__ import annotations

import hashlib
import json
import csv
from io import StringIO
from datetime import date, datetime, timezone
from uuid import uuid4

from app.core.context import get_workspace_id
from app.data.domain_repository import DomainRepository
from app.data.schedule_repository import ScheduleRepository
from app.data.leave_repository import LeaveRepository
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
)
from app.core.errors import ResourceConflict
from app.optimizer.engine import optimize
from app.optimizer.model import OptimizationInput, OptimizationResult, SolverInfo


class ScheduleService:
    def __init__(
        self,
        domain_repository: DomainRepository,
        schedule_repository: ScheduleRepository,
        leave_repository: LeaveRepository,
    ) -> None:
        self.domain_repository = domain_repository
        self.schedule_repository = schedule_repository
        self.leave_repository = leave_repository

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
        return ScheduleInputSnapshot(
            workspace_id=get_workspace_id(),
            start_date=start_date,
            end_date=end_date,
            employees=employees,
            shifts=shifts,
            requirements=requirements,
            rules=self.domain_repository.get_rules(),
            leave_requests=leave_requests,
        )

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
