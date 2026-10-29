"""Workspace-domain CRUD and referential integrity operations."""

from __future__ import annotations

from uuid import uuid4

from pydantic import BaseModel

from app.core.errors import InvalidReference, ResourceNotFound
from app.data.domain_repository import DomainRepository
from app.models.domain import (
    DatedShift,
    DatedShiftCreate,
    DatedShiftUpdate,
    Employee,
    EmployeeCreate,
    EmployeeUpdate,
    SchedulingRules,
    ShiftTemplate,
    ShiftTemplateCreate,
    ShiftTemplateUpdate,
    StaffingRequirement,
    StaffingRequirementCreate,
    StaffingRequirementUpdate,
    Task,
    TaskCreate,
    TaskUpdate,
)


def _identifier(prefix: str) -> str:
    return f"{prefix}_{uuid4().hex[:12]}"


def _merge(current: BaseModel, update: BaseModel, model: type[BaseModel]) -> BaseModel:
    values = current.model_dump()
    values.update(update.model_dump(exclude_unset=True))
    values["id"] = getattr(current, "id")
    return model.model_validate(values)


class DomainService:
    def __init__(self, repository: DomainRepository) -> None:
        self.repository = repository

    def list_employees(self) -> list[Employee]:
        return self.repository.list_employees()

    def get_employee(self, employee_id: str) -> Employee:
        employee = self.repository.get_employee(employee_id)
        if employee is None:
            raise ResourceNotFound("Employee not found")
        return employee

    def create_employee(self, payload: EmployeeCreate) -> Employee:
        employee = Employee(id=_identifier("emp"), **payload.model_dump())
        self._validate_preferred_templates(employee)
        self.repository.save_employee(employee, create=True)
        return employee

    def update_employee(self, employee_id: str, payload: EmployeeUpdate) -> Employee:
        current = self.get_employee(employee_id)
        updated = _merge(current, payload, Employee)
        self._validate_preferred_templates(updated)
        self.repository.save_employee(updated, create=False)
        return updated

    def deactivate_employee(self, employee_id: str) -> Employee:
        self.get_employee(employee_id)
        if not self.repository.deactivate_employee(employee_id):
            raise ResourceNotFound("Employee not found")
        return self.get_employee(employee_id)

    def _validate_preferred_templates(self, employee: Employee) -> None:
        for window in employee.availability:
            for template_id in window.preferred_shift_ids:
                template = self.repository.get_shift_template(template_id)
                if template is None or not template.active:
                    raise InvalidReference(
                        f"Unknown or inactive shift template: {template_id}"
                    )

    def list_shift_templates(self) -> list[ShiftTemplate]:
        return self.repository.list_shift_templates()

    def get_shift_template(self, template_id: str) -> ShiftTemplate:
        item = self.repository.get_shift_template(template_id)
        if item is None:
            raise ResourceNotFound("Shift template not found")
        return item

    def create_shift_template(self, payload: ShiftTemplateCreate) -> ShiftTemplate:
        item = ShiftTemplate(id=_identifier("template"), **payload.model_dump())
        self.repository.save_shift_template(item, create=True)
        return item

    def update_shift_template(
        self, template_id: str, payload: ShiftTemplateUpdate
    ) -> ShiftTemplate:
        current = self.get_shift_template(template_id)
        updated = _merge(current, payload, ShiftTemplate)
        self.repository.save_shift_template(updated, create=False)
        return updated

    def deactivate_shift_template(self, template_id: str) -> ShiftTemplate:
        self.get_shift_template(template_id)
        if not self.repository.deactivate_shift_template(template_id):
            raise ResourceNotFound("Shift template not found")
        return self.get_shift_template(template_id)

    def list_shifts(self) -> list[DatedShift]:
        return self.repository.list_shifts()

    def get_shift(self, shift_id: str) -> DatedShift:
        item = self.repository.get_shift(shift_id)
        if item is None:
            raise ResourceNotFound("Shift not found")
        return item

    def create_shift(self, payload: DatedShiftCreate) -> DatedShift:
        template = None
        if payload.template_id:
            template = self.repository.get_shift_template(payload.template_id)
            if template is None or not template.active:
                raise InvalidReference(f"Unknown or inactive shift template: {payload.template_id}")
        values = payload.model_dump()
        if template and values["required_role"] is None:
            values["required_role"] = template.required_role
        item = DatedShift(id=_identifier("shift"), **values)
        if template:
            requirement = StaffingRequirement(
                id=_identifier("req"),
                shift_id=item.id,
                min_employees=template.min_employees,
                required_skills=template.required_skills,
            )
            self.repository.save_shift_with_requirement(item, requirement)
        else:
            self.repository.save_shift(item, create=True)
        return item

    def update_shift(self, shift_id: str, payload: DatedShiftUpdate) -> DatedShift:
        current = self.get_shift(shift_id)
        updated = _merge(current, payload, DatedShift)
        if updated.template_id:
            template = self.repository.get_shift_template(updated.template_id)
            if template is None or not template.active:
                raise InvalidReference(
                    f"Unknown or inactive shift template: {updated.template_id}"
                )
        self.repository.save_shift(updated, create=False)
        return updated

    def delete_shift(self, shift_id: str) -> None:
        self.get_shift(shift_id)
        if not self.repository.delete("dated_shifts", shift_id):
            raise ResourceNotFound("Shift not found")

    def list_requirements(self) -> list[StaffingRequirement]:
        return self.repository.list_requirements()

    def get_requirement(self, requirement_id: str) -> StaffingRequirement:
        item = self.repository.get_requirement(requirement_id)
        if item is None:
            raise ResourceNotFound("Staffing requirement not found")
        return item

    def create_requirement(
        self, payload: StaffingRequirementCreate
    ) -> StaffingRequirement:
        if not self.repository.has_shift(payload.shift_id):
            raise InvalidReference(f"Unknown dated shift: {payload.shift_id}")
        item = StaffingRequirement(id=_identifier("req"), **payload.model_dump())
        self.repository.save_requirement(item, create=True)
        return item

    def update_requirement(
        self, requirement_id: str, payload: StaffingRequirementUpdate
    ) -> StaffingRequirement:
        current = self.get_requirement(requirement_id)
        updated = _merge(current, payload, StaffingRequirement)
        if not self.repository.has_shift(updated.shift_id):
            raise InvalidReference(f"Unknown dated shift: {updated.shift_id}")
        self.repository.save_requirement(updated, create=False)
        return updated

    def delete_requirement(self, requirement_id: str) -> None:
        self.get_requirement(requirement_id)
        if not self.repository.delete("staffing_requirements", requirement_id):
            raise ResourceNotFound("Staffing requirement not found")

    def list_tasks(self) -> list[Task]:
        return self.repository.list_tasks()

    def get_task(self, task_id: str) -> Task:
        item = self.repository.get_task(task_id)
        if item is None:
            raise ResourceNotFound("Task not found")
        return item

    def create_task(self, payload: TaskCreate) -> Task:
        if payload.employee_id and not self.repository.has_employee(payload.employee_id):
            raise InvalidReference(f"Unknown employee: {payload.employee_id}")
        item = Task(id=_identifier("task"), **payload.model_dump())
        self.repository.save_task(item, create=True)
        return item

    def update_task(self, task_id: str, payload: TaskUpdate) -> Task:
        current = self.get_task(task_id)
        updated = _merge(current, payload, Task)
        if updated.employee_id and not self.repository.has_employee(updated.employee_id):
            raise InvalidReference(f"Unknown employee: {updated.employee_id}")
        self.repository.save_task(updated, create=False)
        return updated

    def delete_task(self, task_id: str) -> None:
        self.get_task(task_id)
        if not self.repository.delete("tasks", task_id):
            raise ResourceNotFound("Task not found")

    def get_rules(self) -> SchedulingRules:
        return self.repository.get_rules()

    def save_rules(self, rules: SchedulingRules) -> SchedulingRules:
        return self.repository.save_rules(rules)
