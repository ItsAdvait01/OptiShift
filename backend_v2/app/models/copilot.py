"""Safe natural-language scheduling directive contracts."""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import Field, model_validator

from app.models.domain import StrictModel
from app.models.domain import AvailabilityWindow, Employee


DirectiveType = Literal[
    "allow_overtime",
    "max_hours_per_day",
    "minimum_rest_hours",
    "max_shifts_per_day",
]
DirectiveStatus = Literal["active", "revoked"]
InterpretationStatus = Literal["ready", "needs_clarification", "unsupported"]


class TemporarySchedulingDirectiveDraft(StrictModel):
    directive_type: DirectiveType
    value: bool | float
    start_date: date
    end_date: date
    summary: str

    @model_validator(mode="after")
    def validate_scope_and_value(self) -> "TemporarySchedulingDirectiveDraft":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date")
        if self.directive_type == "max_hours_per_day" and not isinstance(self.value, bool):
            if not 0 < self.value <= 24:
                raise ValueError("max_hours_per_day must be greater than 0 and at most 24")
        elif self.directive_type == "minimum_rest_hours" and not isinstance(self.value, bool):
            if not 0 <= self.value <= 168:
                raise ValueError("minimum_rest_hours must be between 0 and 168")
        elif self.directive_type == "max_shifts_per_day" and not isinstance(self.value, bool):
            if not 1 <= self.value <= 24 or self.value != int(self.value):
                raise ValueError("max_shifts_per_day must be a whole number from 1 to 24")
        elif self.directive_type == "allow_overtime" and not isinstance(self.value, bool):
            raise ValueError("allow_overtime must be true or false")
        return self


class CopilotInterpretRequest(StrictModel):
    text: str = Field(min_length=3, max_length=1000)


class CopilotInterpretation(StrictModel):
    status: InterpretationStatus
    source_text: str
    summary: str
    explanation: list[str] = Field(default_factory=list)
    clarification: str | None = None
    directive: TemporarySchedulingDirectiveDraft | None = None


class TemporarySchedulingDirectiveCreate(StrictModel):
    source_text: str = Field(min_length=3, max_length=1000)
    directive: TemporarySchedulingDirectiveDraft


class TemporarySchedulingDirective(TemporarySchedulingDirectiveDraft):
    id: str
    source_text: str
    status: DirectiveStatus = "active"
    created_at: datetime
    created_by_user_id: str | None = None
    created_by_name: str
    revoked_at: datetime | None = None


class EmployeeImportRow(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(min_length=1, max_length=120)
    skills: list[str] = Field(default_factory=list)
    hourly_pay: float = Field(ge=0)
    max_weekly_hours: float = Field(default=40, gt=0, le=168)
    availability: list[AvailabilityWindow] = Field(default_factory=list)
    status: Literal["active", "inactive"] = "active"


class EmployeeImportPreviewRequest(StrictModel):
    content: str = Field(min_length=1, max_length=200_000)
    source_name: str | None = Field(default=None, max_length=180)


class EmployeeImportPreview(StrictModel):
    status: Literal["ready", "needs_review", "invalid"]
    source_name: str | None
    detected_columns: list[str]
    rows: list[EmployeeImportRow] = Field(default_factory=list)
    row_errors: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    summary: str


class EmployeeImportConfirmRequest(StrictModel):
    source_name: str | None = Field(default=None, max_length=180)
    rows: list[EmployeeImportRow] = Field(min_length=1, max_length=500)


class EmployeeImportResponse(StrictModel):
    imported: list[Employee]
    count: int
    source_name: str | None
