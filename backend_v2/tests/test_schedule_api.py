from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def _seed_employee(client, *, name="Aisha", role="Barista", pay=20):
    response = client.post(
        "/api/v1/employees",
        json={"name": name, "role": role, "skills": [], "hourly_pay": pay},
    )
    assert response.status_code == 201
    return response.json()


def _seed_shift(client, *, shift_date="2026-10-05", role="Barista", minimum=1):
    response = client.post(
        "/api/v1/shifts",
        json={
            "name": f"{role} shift",
            "shift_date": shift_date,
            "start_time": "09:00",
            "end_time": "13:00",
            "required_role": role,
        },
    )
    assert response.status_code == 201
    shift = response.json()
    requirement = client.post(
        "/api/v1/requirements",
        json={"shift_id": shift["id"], "min_employees": minimum},
    )
    assert requirement.status_code == 201
    return shift


def test_current_schedule_starts_as_an_explicit_empty_envelope(client):
    response = client.get("/api/v1/schedule")
    assert response.status_code == 200
    assert response.json() == {"has_schedule": False, "schedule": None, "is_stale": False}


def test_optimizer_uses_workspace_inputs_and_persists_authoritative_snapshot(client):
    employee = _seed_employee(client)
    shift = _seed_shift(client)

    generated = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-05", "end_date": "2026-10-11"},
    )
    assert generated.status_code == 200
    result = generated.json()
    assert result["status"] == "optimal"
    assert result["stored_as_current"] is True
    assert result["run_id"] == result["schedule_id"]
    assert result["schedule_id"]
    assert result["current_schedule_id"] == result["schedule_id"]
    assert result["assignments"] == [
        {"employee_id": employee["id"], "shift_id": shift["id"], "assigned_date": "2026-10-05"}
    ]

    current = client.get("/api/v1/schedule").json()
    assert current["has_schedule"] is True
    schedule = current["schedule"]
    assert schedule["id"] == result["schedule_id"]
    assert schedule["employees"][0]["id"] == employee["id"]
    assert schedule["shifts"][0]["id"] == shift["id"]
    assert schedule["input_snapshot"]["rules"]["max_hours_per_day"] == 8
    assert len(schedule["input_hash"]) == 64
    assert current["is_stale"] is False


def test_infeasible_run_is_saved_but_does_not_replace_last_valid_schedule(client):
    _seed_employee(client, role="Barista")
    _seed_shift(client, role="Barista")
    period = {"start_date": "2026-10-05", "end_date": "2026-10-11"}
    first = client.post("/api/v1/optimize", json=period).json()
    assert first["status"] == "optimal"

    _seed_shift(client, shift_date="2026-10-06", role="Cashier")
    second = client.post("/api/v1/optimize", json=period).json()
    assert second["status"] == "infeasible"
    assert second["stored_as_current"] is False
    assert second["run_id"] != first["run_id"]
    assert second["schedule_id"] is None
    assert second["current_schedule_id"] == first["schedule_id"]
    assert client.get("/api/v1/schedule").json()["schedule"]["id"] == first["schedule_id"]
    assert len(client.app.state.schedule_repository.list_runs()) == 2
    assert client.get("/api/v1/schedule").json()["is_stale"] is True


def test_date_window_filters_workspace_shifts_and_records_period(client):
    employee = _seed_employee(client)
    first = _seed_shift(client, shift_date="2026-10-05")
    _seed_shift(client, shift_date="2026-10-12")

    generated = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-05", "end_date": "2026-10-05"},
    ).json()
    assert generated["status"] == "optimal"
    schedule = client.get("/api/v1/schedule").json()["schedule"]
    assert [item["id"] for item in schedule["shifts"]] == [first["id"]]
    assert schedule["input_snapshot"]["start_date"] == "2026-10-05"
    assert schedule["input_snapshot"]["end_date"] == "2026-10-05"
    assert schedule["assignments"][0]["employee_id"] == employee["id"]


def test_invalid_date_window_is_rejected_without_creating_a_run(client):
    response = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-06", "end_date": "2026-10-05"},
    )
    assert response.status_code == 422
    assert client.app.state.schedule_repository.list_runs() == []


def test_optimizer_rejects_client_supplied_employee_or_shift_data(client):
    response = client.post(
        "/api/v1/optimize",
        json={
            "start_date": "2026-10-05",
            "end_date": "2026-10-11",
            "employees": [{"id": "fake"}],
        },
    )
    assert response.status_code == 422
    assert client.app.state.schedule_repository.list_runs() == []


def test_optimizer_requires_an_explicit_period(client):
    response = client.post("/api/v1/optimize")
    assert response.status_code == 422
    assert client.app.state.schedule_repository.list_runs() == []


def test_schedule_and_run_records_survive_application_restart(database_path):
    settings = Settings(
        database_path=database_path,
        cors_origins=("http://localhost:5176",),
        default_workspace_name="Test Workspace",
        default_workspace_location="",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
    )
    with TestClient(create_app(settings)) as first_client:
        _seed_employee(first_client)
        _seed_shift(first_client)
        result = first_client.post(
            "/api/v1/optimize",
            json={"start_date": "2026-10-05", "end_date": "2026-10-11"},
        ).json()
        saved_id = result["schedule_id"]

    with TestClient(create_app(settings)) as restarted_client:
        current = restarted_client.get("/api/v1/schedule").json()
        assert current["has_schedule"] is True
        assert current["schedule"]["id"] == saved_id
        assert current["is_stale"] is False
        assert len(restarted_client.app.state.schedule_repository.list_runs()) == 1


def test_workspace_edits_mark_current_schedule_stale_without_mutating_snapshot(client):
    employee = _seed_employee(client)
    _seed_shift(client)
    generated = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-05", "end_date": "2026-10-11"},
    ).json()

    client.patch(
        f"/api/v1/employees/{employee['id']}",
        json={"hourly_pay": 25},
    )
    response = client.get("/api/v1/schedule").json()
    assert response["is_stale"] is True
    assert response["schedule"]["id"] == generated["schedule_id"]
    assert response["schedule"]["employees"][0]["hourly_pay"] == 20


def test_empty_workspace_generation_is_diagnostic_and_does_not_store_schedule(client):
    result = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-05", "end_date": "2026-10-11"},
    ).json()
    assert result["status"] == "error"
    assert result["stored_as_current"] is False
    assert result["violations"] == ["No dated shifts were found for the requested schedule."]
    assert client.get("/api/v1/schedule").json() == {
        "has_schedule": False, "schedule": None, "is_stale": False,
    }
    assert len(client.app.state.schedule_repository.list_runs()) == 1
