import json

from app.data.database import connection as open_connection


def _owner(client):
    response = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Owner",
            "password": "correct horse battery staple",
        },
    )
    body = response.json()
    return {"Authorization": f"Bearer {body['access_token']}"}


def _create_employee_and_schedule(client, headers):
    employee = client.post(
        "/api/v1/employees",
        headers=headers,
        json={
            "name": "Private Employee",
            "role": "Technician",
            "skills": ["triage"],
            "hourly_pay": 100,
            "max_weekly_hours": 40,
        },
    ).json()
    shift = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "name": "Morning",
            "shift_date": "2026-10-15",
            "start_time": "09:00",
            "end_time": "13:00",
            "required_role": "Technician",
        },
    ).json()
    client.post(
        "/api/v1/requirements",
        headers=headers,
        json={"shift_id": shift["id"], "min_employees": 1, "required_skills": ["triage"]},
    )
    schedule = client.post(
        "/api/v1/optimize",
        headers=headers,
        json={"start_date": "2026-10-15", "end_date": "2026-10-15"},
    )
    assert schedule.status_code == 200
    leave = client.post(
        "/api/v1/leave",
        headers=headers,
        json={
            "employee_id": employee["id"],
            "start_date": "2026-10-15",
            "end_date": "2026-10-15",
            "period": "full_day",
            "category": "sick",
            "reason": "Private medical detail",
        },
    )
    assert leave.status_code == 201
    return employee, leave.json()


def test_workspace_export_is_versioned_no_store_and_excludes_demo(client):
    headers = _owner(client)
    employee, _ = _create_employee_and_schedule(client, headers)

    export = client.get("/api/v1/privacy/export", headers=headers)

    assert export.status_code == 200
    assert export.headers["cache-control"] == "no-store"
    payload = export.json()
    assert payload["schema_version"] == 2
    assert payload["workspace_id"] == "default"
    assert any(item["id"] == employee["id"] for item in payload["employees"])
    assert payload["comparisons"] == []
    assert "urbanbrew-cafe-v1" not in json.dumps(payload)


def test_employee_anonymization_scrubs_live_and_serialized_personal_data(client):
    headers = _owner(client)
    employee, leave = _create_employee_and_schedule(client, headers)
    before = client.get("/api/v1/privacy/export", headers=headers).json()
    assert "Private Employee" in json.dumps(before)
    assert "Private medical detail" in json.dumps(before)

    anonymized = client.post(
        f"/api/v1/privacy/employees/{employee['id']}/anonymize",
        headers=headers,
    )
    assert anonymized.status_code == 200
    assert anonymized.json()["name"].startswith("Former employee ")
    assert anonymized.json()["status"] == "inactive"

    after = client.get("/api/v1/privacy/export", headers=headers).json()
    serialized = json.dumps(after)
    assert "Private Employee" not in serialized
    assert "Private medical detail" not in serialized
    assert any(item["id"] == leave["id"] and item["reason"] == "" for item in after["leave_requests"])
    actions = {item["action"] for item in after["audit_events"]}
    assert "employee.anonymized" in actions

    repeated = client.post(
        f"/api/v1/privacy/employees/{employee['id']}/anonymize",
        headers=headers,
    )
    assert repeated.status_code == 200


def test_retention_dry_run_and_purge_are_bounded_and_idempotent(client, database_path):
    headers = _owner(client)
    client.post(
        "/api/v1/retention",
        headers=headers,
        json={"audit_event_days": 1, "schedule_run_days": 1, "leave_request_days": 1},
    )
    dry_run = client.post(
        "/api/v1/retention/purge",
        headers=headers,
        json={"dry_run": True},
    )
    assert dry_run.status_code == 200
    assert dry_run.json()["dry_run"] is True

    with open_connection(database_path) as connection:
        connection.execute(
            "UPDATE audit_events SET occurred_at='2000-01-01T00:00:00+00:00' WHERE action='account.bootstrapped'"
        )
        connection.commit()

    purge = client.post(
        "/api/v1/retention/purge",
        headers=headers,
        json={"dry_run": False},
    )
    assert purge.status_code == 200
    assert purge.json()["audit_events"] >= 1
    repeat = client.post(
        "/api/v1/retention/purge",
        headers=headers,
        json={"dry_run": False},
    )
    assert repeat.status_code == 200
    assert repeat.json()["audit_events"] == 0
