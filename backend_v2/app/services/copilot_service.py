"""Transparent natural-language intake for temporary scheduling rules."""

from __future__ import annotations

import re
import csv
import io
from datetime import date, timedelta

from app.core.errors import ResourceConflict
from app.data.directive_repository import DirectiveRepository
from app.models.copilot import (
    CopilotInterpretation,
    TemporarySchedulingDirectiveCreate,
    TemporarySchedulingDirectiveDraft,
    EmployeeImportConfirmRequest,
    EmployeeImportPreview,
    EmployeeImportPreviewRequest,
    EmployeeImportResponse,
    EmployeeImportRow,
)
from app.models.domain import AvailabilityWindow, EmployeeCreate
from app.services.domain_service import DomainService


class CopilotService:
    def __init__(self, directives: DirectiveRepository) -> None:
        self.directives = directives

    def preview_employee_import(
        self, payload: EmployeeImportPreviewRequest
    ) -> EmployeeImportPreview:
        content = payload.content.lstrip("\ufeff")
        try:
            dialect = self._dialect(content)
            reader = csv.DictReader(io.StringIO(content), dialect=dialect)
            raw_columns = reader.fieldnames or []
            columns = [self._column_name(item) for item in raw_columns]
            missing = sorted({"name", "role", "hourly_pay"} - set(columns))
            if missing:
                return EmployeeImportPreview(
                    status="invalid",
                    source_name=payload.source_name,
                    detected_columns=columns,
                    summary="The import is missing required columns.",
                    row_errors=[f"Missing required column: {item}" for item in missing],
                )
            rows: list[EmployeeImportRow] = []
            errors: list[str] = []
            warnings: list[str] = []
            for row_number, raw in enumerate(reader, start=2):
                try:
                    rows.append(self._employee_row(raw))
                except ValueError as error:
                    errors.append(f"Row {row_number}: {error}")
            if "availability" not in columns:
                warnings.append(
                    "No availability column was found. Imported employees will have no availability restriction until it is added."
                )
            if "skills" not in columns:
                warnings.append("No skills column was found. Imported employees will have no listed skills.")
            if not rows and not errors:
                errors.append("The import contains no employee rows.")
            status = "invalid" if errors and not rows else "needs_review" if errors or warnings else "ready"
            return EmployeeImportPreview(
                status=status,
                source_name=payload.source_name,
                detected_columns=columns,
                rows=rows,
                row_errors=errors,
                warnings=warnings,
                summary=(
                    f"Found {len(rows)} valid employee row(s). Review the preview before confirming."
                    if rows
                    else "No valid employee rows were found."
                ),
            )
        except (csv.Error, ValueError) as error:
            return EmployeeImportPreview(
                status="invalid",
                source_name=payload.source_name,
                detected_columns=[],
                summary="The import could not be parsed.",
                row_errors=[str(error)],
            )

    def confirm_employee_import(
        self,
        payload: EmployeeImportConfirmRequest,
        domain: DomainService,
    ) -> EmployeeImportResponse:
        imported = [
            domain.create_employee(EmployeeCreate(**row.model_dump()))
            for row in payload.rows
        ]
        return EmployeeImportResponse(
            imported=imported,
            count=len(imported),
            source_name=payload.source_name,
        )

    @staticmethod
    def _dialect(content: str) -> csv.Dialect:
        sample = "\n".join(content.splitlines()[:5])
        try:
            return csv.Sniffer().sniff(sample, delimiters=",\t")
        except csv.Error:
            return csv.excel

    @staticmethod
    def _column_name(value: str) -> str:
        normalized = re.sub(r"[^a-z0-9]+", "_", value.strip().casefold()).strip("_")
        aliases = {
            "employee": "name",
            "employee_name": "name",
            "job_title": "role",
            "position": "role",
            "pay": "hourly_pay",
            "hourly_rate": "hourly_pay",
            "max_hours": "max_weekly_hours",
            "weekly_hours": "max_weekly_hours",
            "available": "availability",
        }
        return aliases.get(normalized, normalized)

    @classmethod
    def _employee_row(cls, raw: dict[str | None, str | None]) -> EmployeeImportRow:
        values = {
            cls._column_name(str(key)): (value or "").strip()
            for key, value in raw.items()
            if key is not None
        }
        try:
            hourly_pay = float(values.get("hourly_pay", ""))
        except ValueError as error:
            raise ValueError("hourly_pay must be a number") from error
        try:
            max_weekly_hours = float(values.get("max_weekly_hours") or 40)
        except ValueError as error:
            raise ValueError("max_weekly_hours must be a number") from error
        status = (values.get("status") or "active").casefold()
        if status not in {"active", "inactive"}:
            raise ValueError("status must be active or inactive")
        return EmployeeImportRow(
            name=values.get("name", ""),
            role=values.get("role", ""),
            skills=cls._split_list(values.get("skills", "")),
            hourly_pay=hourly_pay,
            max_weekly_hours=max_weekly_hours,
            availability=cls._availability(values.get("availability", "")),
            status=status,
        )

    @staticmethod
    def _split_list(value: str) -> list[str]:
        return [item.strip() for item in re.split(r"[,;|]", value) if item.strip()]

    @classmethod
    def _availability(cls, value: str) -> list[AvailabilityWindow]:
        if not value:
            return []
        day_names = {
            "mon": 0, "monday": 0, "tue": 1, "tues": 1, "tuesday": 1,
            "wed": 2, "wednesday": 2, "thu": 3, "thur": 3, "thurs": 3,
            "thursday": 3, "fri": 4, "friday": 4, "sat": 5, "saturday": 5,
            "sun": 6, "sunday": 6,
        }
        windows: list[AvailabilityWindow] = []
        for item in re.split(r"[;|]", value):
            match = re.fullmatch(
                r"\s*([A-Za-z]+)\s+(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})\s*",
                item,
            )
            if not match:
                raise ValueError(
                    "availability must use entries like 'Mon 09:00-17:00; Tue 09:00-17:00'"
                )
            day = day_names.get(match.group(1).casefold())
            if day is None:
                raise ValueError(f"unknown availability day: {match.group(1)}")
            windows.append(
                AvailabilityWindow(
                    day_of_week=day,
                    start_time=match.group(2),
                    end_time=match.group(3),
                )
            )
        return windows

    def interpret(self, text: str) -> CopilotInterpretation:
        source = text.strip()
        lowered = source.casefold()
        scope = self._scope(lowered)
        if scope is None:
            return CopilotInterpretation(
                status="needs_clarification",
                source_text=source,
                summary="I need a date or week before I can apply this rule.",
                clarification="Tell me the date range, for example 'this week' or 'from 2026-11-02 to 2026-11-08'.",
                explanation=["Temporary rules must have an explicit start and end date."],
            )

        matches: list[tuple[str, bool | float, str]] = []
        if re.search(r"\b(no|avoid|don't allow|do not allow)\s+overtime\b", lowered):
            matches.append(("allow_overtime", False, "Do not allow overtime"))
        elif re.search(r"\b(allow|permit)\s+(limited\s+)?overtime\b", lowered):
            matches.append(("allow_overtime", True, "Allow limited overtime"))

        hours = re.search(
            r"\b(?:maximum|max|limit(?:ed)?\s+to)\s+(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\s*(?:per|a|/)\s*day\b",
            lowered,
        )
        if hours:
            matches.append(("max_hours_per_day", float(hours.group(1)), f"Limit shifts to {hours.group(1)} hours per day"))

        rest = re.search(
            r"\b(?:minimum|min)\s+rest(?:\s+between\s+shifts)?\s*(?:of|to)?\s*(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b",
            lowered,
        )
        if rest:
            matches.append(("minimum_rest_hours", float(rest.group(1)), f"Require {rest.group(1)} hours of rest between shifts"))

        shifts = re.search(
            r"\b(?:no more than|max(?:imum)?)\s+(\d+)\s+shifts?\s*(?:per|a|/)\s*day\b",
            lowered,
        )
        if shifts:
            matches.append(("max_shifts_per_day", float(shifts.group(1)), f"Allow at most {shifts.group(1)} shift(s) per day"))

        if len(matches) == 0:
            return CopilotInterpretation(
                status="unsupported",
                source_text=source,
                summary="I could not identify a supported temporary scheduling rule.",
                clarification="Try 'No overtime this week', 'maximum 6 hours per day from 2026-11-02 to 2026-11-08', or 'minimum rest 10 hours on 2026-11-05'.",
                explanation=["The first Co-pilot slice supports temporary overtime, daily-hours, rest, and daily-shift-count rules."],
            )
        if len(matches) > 1:
            return CopilotInterpretation(
                status="needs_clarification",
                source_text=source,
                summary="I found more than one rule in that request.",
                clarification="Confirm one temporary rule at a time so each change has a clear audit trail.",
                explanation=["Multiple rule changes are not silently combined."],
            )

        directive_type, value, summary = matches[0]
        directive = TemporarySchedulingDirectiveDraft(
            directive_type=directive_type,
            value=value,
            start_date=scope[0],
            end_date=scope[1],
            summary=summary,
        )
        return CopilotInterpretation(
            status="ready",
            source_text=source,
            summary=f"{summary} from {scope[0].isoformat()} through {scope[1].isoformat()}.",
            explanation=[
                "This is a temporary rule only; the saved workspace rules will not be changed.",
                "Review and confirm it before generating a schedule.",
            ],
            directive=directive,
        )

    def confirm(
        self,
        payload: TemporarySchedulingDirectiveCreate,
        created_by_user_id: str | None,
        created_by_name: str,
    ):
        if payload.directive.end_date < payload.directive.start_date:
            raise ResourceConflict("Temporary rule dates are invalid.")
        return self.directives.create(payload, created_by_user_id, created_by_name)

    @staticmethod
    def _scope(text: str) -> tuple[date, date] | None:
        range_match = re.search(
            r"(?:from\s+)?(\d{4}-\d{2}-\d{2})\s+(?:to|through|until|and)\s+(\d{4}-\d{2}-\d{2})",
            text,
        )
        if range_match:
            return date.fromisoformat(range_match.group(1)), date.fromisoformat(range_match.group(2))
        week_match = re.search(r"\bweek\s+of\s+(\d{4}-\d{2}-\d{2})\b", text)
        if week_match:
            start = date.fromisoformat(week_match.group(1))
            start -= timedelta(days=start.weekday())
            return start, start + timedelta(days=6)
        on_match = re.search(r"\bon\s+(\d{4}-\d{2}-\d{2})\b", text)
        if on_match:
            day = date.fromisoformat(on_match.group(1))
            return day, day
        if re.search(r"\bthis\s+week\b", text):
            start = date.today() - timedelta(days=date.today().weekday())
            return start, start + timedelta(days=6)
        return None
