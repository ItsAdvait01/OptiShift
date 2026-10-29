"""Run the core authenticated workflow against a dedicated PostgreSQL database.

Usage:
  OPTISHIFT_DATABASE_URL='postgresql://...' \
  PYTHONPATH=. ../backend/venv/bin/python scripts/postgres_smoke.py

The command intentionally does not create or drop databases. Use a disposable
database for the smoke and keep its credentials outside the repository.
"""

from __future__ import annotations

import os
from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def main() -> None:
    database_url = os.environ.get("OPTISHIFT_DATABASE_URL")
    if not database_url or not database_url.startswith(("postgres://", "postgresql://")):
        raise SystemExit("OPTISHIFT_DATABASE_URL must point to a disposable PostgreSQL database")

    settings = Settings(
        database_path=Path("/unused/optishift.sqlite3"),
        database_url=database_url,
        cors_origins=("http://localhost:5173",),
        default_workspace_name="PostgreSQL Smoke Workspace",
        default_workspace_location="Mumbai",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
        auth_required=True,
    )
    with TestClient(create_app(settings)) as client:
        bootstrap = client.post(
            "/api/v1/auth/bootstrap",
            json={
                "email": "postgres-smoke-owner@example.com",
                "display_name": "PostgreSQL Smoke Owner",
                "password": "smoke-password-not-production",
            },
        )
        assert bootstrap.status_code == 201, bootstrap.text
        headers = {"Authorization": f"Bearer {bootstrap.json()['access_token']}"}
        assert client.get("/api/v1/workspace", headers=headers).status_code == 200

        employee = client.post(
            "/api/v1/employees",
            headers=headers,
            json={"name": "PostgreSQL Employee", "role": "Barista", "hourly_pay": 150},
        )
        assert employee.status_code == 201, employee.text

        template = client.post(
            "/api/v1/shift-templates",
            headers=headers,
            json={
                "name": "Morning",
                "start_time": "07:00",
                "end_time": "15:00",
                "required_role": "Barista",
                "min_employees": 1,
                "required_skills": ["barista"],
            },
        )
        assert template.status_code == 201, template.text
        shift = client.post(
            "/api/v1/shifts",
            headers=headers,
            json={
                "template_id": template.json()["id"],
                "name": "Morning",
                "shift_date": "2026-10-05",
                "start_time": "07:00",
                "end_time": "15:00",
                "required_role": "Barista",
            },
        )
        assert shift.status_code == 201, shift.text
        assert client.get("/api/v1/requirements", headers=headers).json()

        task = client.post(
            "/api/v1/tasks",
            headers=headers,
            json={
                "title": "PostgreSQL smoke task",
                "task_date": "2026-10-05",
                "start_time": "08:00",
                "end_time": "09:00",
                "required_skills": [],
                "criticality": "medium",
                "priority": 3,
                "replacement_allowed": True,
            },
        )
        assert task.status_code == 201, task.text

        leave = client.post(
            "/api/v1/leave",
            headers=headers,
            json={
                "employee_id": employee.json()["id"],
                "start_date": "2026-10-05",
                "end_date": "2026-10-05",
                "period": "full_day",
                "category": "personal",
                "reason": "postgres smoke",
            },
        )
        assert leave.status_code == 201, leave.text
        activity = client.get("/api/v1/activity", headers=headers)
        assert activity.status_code == 200 and activity.json()

    print("PostgreSQL smoke passed: auth, workspace, employee, demand, task, leave, activity")


if __name__ == "__main__":
    main()
