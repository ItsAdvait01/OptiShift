"""SQLite repository for workspace employees, shift demand, tasks, and rules."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, TypeVar

from app.core.context import DEFAULT_WORKSPACE_ID, get_workspace_id
from app.core.errors import ResourceConflict
from app.data.database import DatabaseConnection, DatabaseTarget, connection as open_connection
from app.models.domain import (
    DatedShift,
    Employee,
    SchedulingRules,
    ShiftTemplate,
    StaffingRequirement,
    Task,
)

ModelT = TypeVar("ModelT")


class DomainRepository:
    """Owns schema and persistence for B02 workspace-domain data."""

    WORKSPACE_ID = DEFAULT_WORKSPACE_ID

    def __init__(self, database_path: DatabaseTarget) -> None:
        self.database_path = database_path

    @contextmanager
    def _connection(self) -> Iterator[DatabaseConnection]:
        with open_connection(self.database_path) as connection:
            yield connection

    def initialize(self) -> None:
        with self._connection() as connection:
            if not connection.is_postgres:
                connection.executescript(
                    """
                CREATE TABLE IF NOT EXISTS employees (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL,
                    skills_json TEXT NOT NULL,
                    hourly_pay REAL NOT NULL CHECK(hourly_pay >= 0),
                    max_weekly_hours REAL NOT NULL CHECK(max_weekly_hours > 0 AND max_weekly_hours <= 168),
                    availability_json TEXT NOT NULL,
                    status TEXT NOT NULL CHECK(status IN ('active', 'inactive'))
                );
                CREATE TABLE IF NOT EXISTS shift_templates (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    name TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    required_role TEXT,
                    min_employees INTEGER NOT NULL CHECK(min_employees >= 0),
                    required_skills_json TEXT NOT NULL,
                    active INTEGER NOT NULL CHECK(active IN (0, 1))
                );
                CREATE TABLE IF NOT EXISTS dated_shifts (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    template_id TEXT REFERENCES shift_templates(id) ON DELETE SET NULL,
                    name TEXT NOT NULL,
                    shift_date TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    required_role TEXT
                );
                CREATE TABLE IF NOT EXISTS staffing_requirements (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    shift_id TEXT NOT NULL UNIQUE REFERENCES dated_shifts(id) ON DELETE CASCADE,
                    min_employees INTEGER NOT NULL CHECK(min_employees >= 0),
                    required_skills_json TEXT NOT NULL,
                    minimum_roles_json TEXT NOT NULL DEFAULT '{}',
                    minimum_skills_json TEXT NOT NULL DEFAULT '{}'
                );
                CREATE TABLE IF NOT EXISTS tasks (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
                    title TEXT NOT NULL,
                    task_date TEXT NOT NULL,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    employee_id TEXT REFERENCES employees(id) ON DELETE SET NULL,
                    required_skills_json TEXT NOT NULL,
                    criticality TEXT NOT NULL CHECK(criticality IN ('critical', 'high', 'medium', 'low')),
                    priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 5),
                    replacement_allowed INTEGER NOT NULL CHECK(replacement_allowed IN (0, 1))
                );
                CREATE TABLE IF NOT EXISTS scheduling_rules (
                    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
                    default_max_weekly_hours REAL NOT NULL,
                    max_hours_per_day REAL NOT NULL,
                    minimum_rest_hours REAL NOT NULL,
                    max_shifts_per_day INTEGER NOT NULL,
                    allow_overtime INTEGER NOT NULL,
                    rotate_weekends INTEGER NOT NULL,
                    honor_preferences INTEGER NOT NULL,
                    weights_json TEXT NOT NULL
                    );
                    """
                )
                employee_columns = connection.table_columns("employees")
                if "user_id" not in employee_columns:
                    connection.execute(
                        "ALTER TABLE employees ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL"
                    )
                requirement_columns = connection.table_columns("staffing_requirements")
                if "minimum_roles_json" not in requirement_columns:
                    connection.execute(
                        "ALTER TABLE staffing_requirements ADD COLUMN minimum_roles_json TEXT NOT NULL DEFAULT '{}'"
                    )
                if "minimum_skills_json" not in requirement_columns:
                    connection.execute(
                        "ALTER TABLE staffing_requirements ADD COLUMN minimum_skills_json TEXT NOT NULL DEFAULT '{}'"
                    )
            default_rules = SchedulingRules()
            connection.execute(
                """
                INSERT INTO scheduling_rules (
                    workspace_id, default_max_weekly_hours, max_hours_per_day,
                    minimum_rest_hours, max_shifts_per_day, allow_overtime,
                    rotate_weekends, honor_preferences, weights_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(workspace_id) DO NOTHING
                """,
                (
                    self.WORKSPACE_ID,
                    default_rules.default_max_weekly_hours,
                    default_rules.max_hours_per_day,
                    default_rules.minimum_rest_hours,
                    default_rules.max_shifts_per_day,
                    int(default_rules.allow_overtime),
                    int(default_rules.rotate_weekends),
                    int(default_rules.honor_preferences),
                    json.dumps(default_rules.weights.model_dump()),
                ),
            )

    @staticmethod
    def _json(value: Any) -> str:
        return json.dumps(value, ensure_ascii=False)

    @staticmethod
    def _employee(row: sqlite3.Row) -> Employee:
        return Employee.model_validate(
            {
                "id": row["id"],
                "user_id": row["user_id"],
                "name": row["name"],
                "role": row["role"],
                "skills": json.loads(row["skills_json"]),
                "hourly_pay": row["hourly_pay"],
                "max_weekly_hours": row["max_weekly_hours"],
                "availability": json.loads(row["availability_json"]),
                "status": row["status"],
            }
        )

    @staticmethod
    def _shift_template(row: sqlite3.Row) -> ShiftTemplate:
        return ShiftTemplate.model_validate(
            {
                "id": row["id"],
                "name": row["name"],
                "start_time": row["start_time"],
                "end_time": row["end_time"],
                "required_role": row["required_role"],
                "min_employees": row["min_employees"],
                "required_skills": json.loads(row["required_skills_json"]),
                "active": bool(row["active"]),
            }
        )

    @staticmethod
    def _dated_shift(row: sqlite3.Row) -> DatedShift:
        return DatedShift.model_validate(
            {
                "id": row["id"],
                "template_id": row["template_id"],
                "name": row["name"],
                "shift_date": row["shift_date"],
                "start_time": row["start_time"],
                "end_time": row["end_time"],
                "required_role": row["required_role"],
            }
        )

    @staticmethod
    def _requirement(row: sqlite3.Row) -> StaffingRequirement:
        return StaffingRequirement.model_validate(
            {
                "id": row["id"],
                "shift_id": row["shift_id"],
                "min_employees": row["min_employees"],
                "required_skills": json.loads(row["required_skills_json"]),
                "minimum_roles": json.loads(row["minimum_roles_json"]),
                "minimum_skills": json.loads(row["minimum_skills_json"]),
            }
        )

    @staticmethod
    def _task(row: sqlite3.Row) -> Task:
        return Task.model_validate(
            {
                "id": row["id"],
                "title": row["title"],
                "task_date": row["task_date"],
                "start_time": row["start_time"],
                "end_time": row["end_time"],
                "employee_id": row["employee_id"],
                "required_skills": json.loads(row["required_skills_json"]),
                "criticality": row["criticality"],
                "priority": row["priority"],
                "replacement_allowed": bool(row["replacement_allowed"]),
            }
        )

    def _list(self, table: str, mapper: Any) -> list[Any]:
        with self._connection() as connection:
            rows = connection.execute(
                f"SELECT * FROM {table} WHERE workspace_id = ? ORDER BY id",
                (get_workspace_id(),),
            ).fetchall()
        return [mapper(row) for row in rows]

    def _get(self, table: str, resource_id: str, mapper: Any) -> Any | None:
        with self._connection() as connection:
            row = connection.execute(
                f"SELECT * FROM {table} WHERE id = ? AND workspace_id = ?",
                (resource_id, get_workspace_id()),
            ).fetchone()
        return mapper(row) if row else None

    def _insert(self, sql: str, values: tuple[Any, ...]) -> None:
        try:
            with self._connection() as connection:
                connection.execute(sql, values)
        except sqlite3.IntegrityError as error:
            raise ResourceConflict(str(error)) from error

    def _update(self, sql: str, values: tuple[Any, ...]) -> None:
        try:
            with self._connection() as connection:
                cursor = connection.execute(sql, values)
                if cursor.rowcount == 0:
                    raise KeyError
        except sqlite3.IntegrityError as error:
            raise ResourceConflict(str(error)) from error
        except KeyError:
            raise

    def list_employees(self) -> list[Employee]:
        return self._list("employees", self._employee)

    def get_employee(self, employee_id: str) -> Employee | None:
        return self._get("employees", employee_id, self._employee)

    def get_employee_by_user(self, user_id: str) -> Employee | None:
        with self._connection() as connection:
            row = connection.execute(
                """SELECT * FROM employees
                   WHERE user_id = ? AND workspace_id = ?""",
                (user_id, get_workspace_id()),
            ).fetchone()
        return self._employee(row) if row else None

    def save_employee(self, employee: Employee, *, create: bool) -> None:
        values = (
            employee.id,
            get_workspace_id(),
            employee.user_id,
            employee.name,
            employee.role,
            self._json(employee.skills),
            employee.hourly_pay,
            employee.max_weekly_hours,
            self._json([item.model_dump(mode="json") for item in employee.availability]),
            employee.status,
        )
        if create:
            self._insert(
                """INSERT INTO employees
                   (id, workspace_id, user_id, name, role, skills_json, hourly_pay,
                    max_weekly_hours, availability_json, status)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                values,
            )
        else:
            self._update(
                """UPDATE employees SET user_id=?, name=?, role=?, skills_json=?,
                   hourly_pay=?, max_weekly_hours=?, availability_json=?, status=?
                   WHERE id=? AND workspace_id=?""",
                (*values[2:], values[0], values[1]),
            )

    def link_employee_user(self, employee_id: str, user_id: str) -> Employee:
        try:
            with self._connection() as connection:
                employee = connection.execute(
                    """SELECT id FROM employees
                       WHERE id = ? AND workspace_id = ?""",
                    (employee_id, get_workspace_id()),
                ).fetchone()
                if employee is None:
                    raise KeyError
                linked = connection.execute(
                    """SELECT id FROM employees
                       WHERE user_id = ? AND workspace_id = ? AND id != ?""",
                    (user_id, get_workspace_id(), employee_id),
                ).fetchone()
                if linked is not None:
                    raise ResourceConflict("This user is already linked to another employee in this workspace.")
                connection.execute(
                    """UPDATE employees SET user_id = ?
                       WHERE id = ? AND workspace_id = ?""",
                    (user_id, employee_id, get_workspace_id()),
                )
        except sqlite3.IntegrityError as error:
            raise ResourceConflict(str(error)) from error
        except KeyError as error:
            raise ResourceConflict("Employee not found") from error
        employee = self.get_employee(employee_id)
        if employee is None:
            raise ResourceConflict("Employee not found")
        return employee

    def unlink_employee_user(self, employee_id: str) -> Employee:
        with self._connection() as connection:
            cursor = connection.execute(
                """UPDATE employees SET user_id = NULL
                   WHERE id = ? AND workspace_id = ?""",
                (employee_id, get_workspace_id()),
            )
            if cursor.rowcount == 0:
                raise KeyError
        employee = self.get_employee(employee_id)
        if employee is None:
            raise ResourceConflict("Employee not found")
        return employee

    def list_shift_templates(self) -> list[ShiftTemplate]:
        return self._list("shift_templates", self._shift_template)

    def get_shift_template(self, template_id: str) -> ShiftTemplate | None:
        return self._get("shift_templates", template_id, self._shift_template)

    def save_shift_template(self, item: ShiftTemplate, *, create: bool) -> None:
        values = (
            item.id,
            get_workspace_id(),
            item.name,
            item.start_time.isoformat(),
            item.end_time.isoformat(),
            item.required_role,
            item.min_employees,
            self._json(item.required_skills),
            int(item.active),
        )
        if create:
            self._insert("INSERT INTO shift_templates VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", values)
        else:
            self._update(
                """UPDATE shift_templates SET name=?, start_time=?, end_time=?,
                   required_role=?, min_employees=?, required_skills_json=?, active=?
                   WHERE id=? AND workspace_id=?""",
                (*values[2:], values[0], values[1]),
            )

    def list_shifts(self) -> list[DatedShift]:
        return self._list("dated_shifts", self._dated_shift)

    def get_shift(self, shift_id: str) -> DatedShift | None:
        return self._get("dated_shifts", shift_id, self._dated_shift)

    def save_shift(self, item: DatedShift, *, create: bool) -> None:
        values = (
            item.id,
            get_workspace_id(),
            item.template_id,
            item.name,
            item.shift_date.isoformat(),
            item.start_time.isoformat(),
            item.end_time.isoformat(),
            item.required_role,
        )
        if create:
            self._insert("INSERT INTO dated_shifts VALUES (?, ?, ?, ?, ?, ?, ?, ?)", values)
        else:
            self._update(
                """UPDATE dated_shifts SET template_id=?, name=?, shift_date=?,
                   start_time=?, end_time=?, required_role=? WHERE id=? AND workspace_id=?""",
                (*values[2:], values[0], values[1]),
            )

    def save_shift_with_requirement(
        self, item: DatedShift, requirement: StaffingRequirement
    ) -> None:
        shift_values = (
            item.id,
            get_workspace_id(),
            item.template_id,
            item.name,
            item.shift_date.isoformat(),
            item.start_time.isoformat(),
            item.end_time.isoformat(),
            item.required_role,
        )
        requirement_values = (
            requirement.id,
            get_workspace_id(),
            requirement.shift_id,
            requirement.min_employees,
            self._json(requirement.required_skills),
            self._json(requirement.minimum_roles),
            self._json(requirement.minimum_skills),
        )
        try:
            with self._connection() as connection:
                connection.execute(
                    "INSERT INTO dated_shifts VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    shift_values,
                )
                connection.execute(
                    """INSERT INTO staffing_requirements (
                           id, workspace_id, shift_id, min_employees, required_skills_json,
                           minimum_roles_json, minimum_skills_json
                       ) VALUES (?, ?, ?, ?, ?, ?, ?)""",
                    requirement_values,
                )
        except sqlite3.IntegrityError as error:
            raise ResourceConflict(str(error)) from error

    def list_requirements(self) -> list[StaffingRequirement]:
        return self._list("staffing_requirements", self._requirement)

    def get_requirement(self, requirement_id: str) -> StaffingRequirement | None:
        return self._get("staffing_requirements", requirement_id, self._requirement)

    def get_requirement_for_shift(self, shift_id: str) -> StaffingRequirement | None:
        with self._connection() as connection:
            row = connection.execute(
                """SELECT * FROM staffing_requirements
                   WHERE shift_id = ? AND workspace_id = ?""",
                (shift_id, get_workspace_id()),
            ).fetchone()
        return self._requirement(row) if row else None

    def save_requirement(self, item: StaffingRequirement, *, create: bool) -> None:
        values = (
            item.id,
            get_workspace_id(),
            item.shift_id,
            item.min_employees,
            self._json(item.required_skills),
            self._json(item.minimum_roles),
            self._json(item.minimum_skills),
        )
        if create:
            self._insert(
                """INSERT INTO staffing_requirements (
                       id, workspace_id, shift_id, min_employees, required_skills_json,
                       minimum_roles_json, minimum_skills_json
                   ) VALUES (?, ?, ?, ?, ?, ?, ?)""",
                values,
            )
        else:
            self._update(
                """UPDATE staffing_requirements SET shift_id=?, min_employees=?,
                   required_skills_json=?, minimum_roles_json=?, minimum_skills_json=?
                   WHERE id=? AND workspace_id=?""",
                (*values[2:], values[0], values[1]),
            )

    def list_tasks(self) -> list[Task]:
        return self._list("tasks", self._task)

    def get_task(self, task_id: str) -> Task | None:
        return self._get("tasks", task_id, self._task)

    def save_task(self, item: Task, *, create: bool) -> None:
        values = (
            item.id,
            get_workspace_id(),
            item.title,
            item.task_date.isoformat(),
            item.start_time.isoformat(),
            item.end_time.isoformat(),
            item.employee_id,
            self._json(item.required_skills),
            item.criticality,
            item.priority,
            int(item.replacement_allowed),
        )
        if create:
            self._insert("INSERT INTO tasks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", values)
        else:
            self._update(
                """UPDATE tasks SET title=?, task_date=?, start_time=?, end_time=?,
                   employee_id=?, required_skills_json=?, criticality=?, priority=?,
                   replacement_allowed=? WHERE id=? AND workspace_id=?""",
                (*values[2:], values[0], values[1]),
            )

    def deactivate_employee(self, employee_id: str) -> bool:
        return self._deactivate("employees", employee_id, "status = 'inactive'")

    def deactivate_shift_template(self, template_id: str) -> bool:
        return self._deactivate("shift_templates", template_id, "active = 0")

    def _deactivate(self, table: str, resource_id: str, assignment: str) -> bool:
        with self._connection() as connection:
            cursor = connection.execute(
                f"UPDATE {table} SET {assignment} WHERE id = ? AND workspace_id = ?",
                (resource_id, get_workspace_id()),
            )
            return cursor.rowcount > 0

    def delete(self, table: str, resource_id: str) -> bool:
        with self._connection() as connection:
            cursor = connection.execute(
                f"DELETE FROM {table} WHERE id = ? AND workspace_id = ?",
                (resource_id, get_workspace_id()),
            )
            return cursor.rowcount > 0

    def get_rules(self) -> SchedulingRules:
        with self._connection() as connection:
            row = connection.execute(
                "SELECT * FROM scheduling_rules WHERE workspace_id = ?",
                (get_workspace_id(),),
            ).fetchone()
        if row is None:
            raise RuntimeError("Scheduling rules were not initialized")
        return SchedulingRules.model_validate(
            {
                "default_max_weekly_hours": row["default_max_weekly_hours"],
                "max_hours_per_day": row["max_hours_per_day"],
                "minimum_rest_hours": row["minimum_rest_hours"],
                "max_shifts_per_day": row["max_shifts_per_day"],
                "allow_overtime": bool(row["allow_overtime"]),
                "rotate_weekends": bool(row["rotate_weekends"]),
                "honor_preferences": bool(row["honor_preferences"]),
                "weights": json.loads(row["weights_json"]),
            }
        )

    def save_rules(self, rules: SchedulingRules) -> SchedulingRules:
        with self._connection() as connection:
            connection.execute(
                """UPDATE scheduling_rules SET default_max_weekly_hours=?,
                   max_hours_per_day=?, minimum_rest_hours=?, max_shifts_per_day=?,
                   allow_overtime=?, rotate_weekends=?, honor_preferences=?, weights_json=?
                   WHERE workspace_id=?""",
                (
                    rules.default_max_weekly_hours,
                    rules.max_hours_per_day,
                    rules.minimum_rest_hours,
                    rules.max_shifts_per_day,
                    int(rules.allow_overtime),
                    int(rules.rotate_weekends),
                    int(rules.honor_preferences),
                    self._json(rules.weights.model_dump()),
                    get_workspace_id(),
                ),
            )
        return self.get_rules()

    def has_shift_template(self, template_id: str) -> bool:
        return self._get("shift_templates", template_id, self._shift_template) is not None

    def has_shift(self, shift_id: str) -> bool:
        return self._get("dated_shifts", shift_id, self._dated_shift) is not None

    def has_employee(self, employee_id: str) -> bool:
        return self._get("employees", employee_id, self._employee) is not None
