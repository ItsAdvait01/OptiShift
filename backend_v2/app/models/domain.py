"""Canonical workspace-domain models for the new backend."""

from __future__ import annotations

from datetime import date, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AvailabilityWindow(StrictModel):
    day_of_week: int = Field(ge=0, le=6)
    start_time: time
    end_time: time
    preferred_shift_ids: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_window(self) -> "AvailabilityWindow":
        if self.end_time <= self.start_time:
            raise ValueError("Availability must end later on the same day")
        return self


class EmployeeCreate(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    role: str = Field(min_length=1, max_length=120)
    skills: list[str] = Field(default_factory=list)
    hourly_pay: float = Field(ge=0)
    max_weekly_hours: float = Field(default=40, gt=0, le=168)
    availability: list[AvailabilityWindow] = Field(default_factory=list)
    status: Literal["active", "inactive"] = "active"

    @field_validator("name", "role")
    @classmethod
    def trim_required_text(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Value cannot be blank")
        return trimmed

    @field_validator("skills")
    @classmethod
    def normalize_skills(cls, values: list[str]) -> list[str]:
        normalized = [value.strip() for value in values]
        if any(not value for value in normalized):
            raise ValueError("Skills cannot be blank")
        return list(dict.fromkeys(normalized))

    @model_validator(mode="after")
    def validate_availability(self) -> "EmployeeCreate":
        by_day: dict[int, list[AvailabilityWindow]] = {}
        for window in self.availability:
            by_day.setdefault(window.day_of_week, []).append(window)
        for windows in by_day.values():
            ordered = sorted(windows, key=lambda window: window.start_time)
            if any(right.start_time < left.end_time for left, right in zip(ordered, ordered[1:])):
                raise ValueError("Availability windows cannot overlap on the same day")
        return self


class Employee(EmployeeCreate):
    id: str
    user_id: str | None = None


class EmployeeUpdate(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    role: str | None = Field(default=None, min_length=1, max_length=120)
    skills: list[str] | None = None
    hourly_pay: float | None = Field(default=None, ge=0)
    max_weekly_hours: float | None = Field(default=None, gt=0, le=168)
    availability: list[AvailabilityWindow] | None = None
    status: Literal["active", "inactive"] | None = None


class ShiftTemplateCreate(StrictModel):
    name: str = Field(min_length=1, max_length=120)
    start_time: time
    end_time: time
    required_role: str | None = Field(default=None, max_length=120)
    min_employees: int = Field(default=1, ge=0)
    required_skills: list[str] = Field(default_factory=list)
    active: bool = True

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Name cannot be blank")
        return trimmed


class ShiftTemplate(ShiftTemplateCreate):
    id: str


class ShiftTemplateUpdate(StrictModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    start_time: time | None = None
    end_time: time | None = None
    required_role: str | None = Field(default=None, max_length=120)
    min_employees: int | None = Field(default=None, ge=0)
    required_skills: list[str] | None = None
    active: bool | None = None


class DatedShiftCreate(StrictModel):
    template_id: str | None = None
    name: str = Field(min_length=1, max_length=120)
    shift_date: date
    start_time: time
    end_time: time
    required_role: str | None = Field(default=None, max_length=120)


class DatedShift(DatedShiftCreate):
    id: str


class DatedShiftUpdate(StrictModel):
    template_id: str | None = None
    name: str | None = Field(default=None, min_length=1, max_length=120)
    shift_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    required_role: str | None = Field(default=None, max_length=120)


class StaffingRequirementCreate(StrictModel):
    shift_id: str
    min_employees: int = Field(ge=0)
    required_skills: list[str] = Field(default_factory=list)
    minimum_roles: dict[str, int] = Field(default_factory=dict)
    minimum_skills: dict[str, int] = Field(default_factory=dict)

    @field_validator("minimum_roles", "minimum_skills")
    @classmethod
    def normalize_minimum_counts(cls, values: dict[str, int]) -> dict[str, int]:
        normalized: dict[str, int] = {}
        for name, count in values.items():
            key = name.strip()
            if not key or key in normalized:
                raise ValueError("Minimum role/skill names must be nonblank and unique after trimming")
            normalized[key] = count
        return normalized

    @model_validator(mode="after")
    def validate_minimum_counts(self) -> "StaffingRequirementCreate":
        for label, counts in (("role", self.minimum_roles), ("skill", self.minimum_skills)):
            for name, count in counts.items():
                if count < 1:
                    raise ValueError(f"Minimum {label} counts need a nonblank name and a count of at least one")
        return self


class StaffingRequirement(StaffingRequirementCreate):
    id: str


class StaffingRequirementUpdate(StrictModel):
    shift_id: str | None = None
    min_employees: int | None = Field(default=None, ge=0)
    required_skills: list[str] | None = None
    minimum_roles: dict[str, int] | None = None
    minimum_skills: dict[str, int] | None = None


class TaskCreate(StrictModel):
    title: str = Field(min_length=1, max_length=180)
    task_date: date
    start_time: time
    end_time: time
    employee_id: str | None = None
    required_skills: list[str] = Field(default_factory=list)
    criticality: Literal["critical", "high", "medium", "low"] = "medium"
    priority: int = Field(default=3, ge=1, le=5)
    replacement_allowed: bool = True

    @model_validator(mode="after")
    def validate_task_window(self) -> "TaskCreate":
        if self.end_time <= self.start_time:
            raise ValueError("Task must end later on the same day")
        return self


class Task(TaskCreate):
    id: str


class TaskUpdate(StrictModel):
    title: str | None = Field(default=None, min_length=1, max_length=180)
    task_date: date | None = None
    start_time: time | None = None
    end_time: time | None = None
    employee_id: str | None = None
    required_skills: list[str] | None = None
    criticality: Literal["critical", "high", "medium", "low"] | None = None
    priority: int | None = Field(default=None, ge=1, le=5)
    replacement_allowed: bool | None = None


class ObjectiveWeights(StrictModel):
    labor_cost: float = Field(default=1.0, ge=0)
    extra_hours: float = Field(default=10.0, ge=0)
    preference: float = Field(default=0.0, ge=0)
    balance: float = Field(default=0.5, ge=0)


class SchedulingRules(StrictModel):
    default_max_weekly_hours: float = Field(default=40, gt=0, le=168)
    max_hours_per_day: float = Field(default=8, gt=0, le=24)
    minimum_rest_hours: float = Field(default=12, ge=0, le=168)
    max_shifts_per_day: int = Field(default=1, ge=1, le=24)
    allow_overtime: bool = False
    rotate_weekends: bool = True
    honor_preferences: bool = True
    weights: ObjectiveWeights = Field(default_factory=ObjectiveWeights)
