from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def _seed_normal_schedule(client):
    employee = client.post("/api/v1/employees", json={
        "name": "Workspace employee", "role": "Barista", "skills": [], "hourly_pay": 20,
    }).json()
    shift = client.post("/api/v1/shifts", json={
        "name": "Workspace shift", "shift_date": "2026-10-05",
        "start_time": "09:00", "end_time": "13:00", "required_role": "Barista",
    }).json()
    client.post("/api/v1/requirements", json={"shift_id": shift["id"], "min_employees": 1})
    result = client.post("/api/v1/optimize", json={
        "start_date": "2026-10-05", "end_date": "2026-10-05",
    }).json()
    assert result["status"] == "optimal"
    return employee, result


def test_demo_fixture_is_seven_people_and_twenty_one_shifts(client):
    dataset = client.get("/api/v1/demo").json()
    assert len(dataset["employees"]) == 7
    assert len(dataset["shifts"]) == 21
    assert len(dataset["requirements"]) == 21
    assert {shift["id"].split("-")[0] for shift in dataset["shifts"]} == {
        "morning", "afternoon", "evening",
    }
    assert client.get("/api/v1/employees").json() == []


def test_demo_runs_real_optimizer_and_demo_reset_cannot_clear_workspace(client):
    employee, normal_result = _seed_normal_schedule(client)
    run = client.post("/api/v1/demo/run")
    assert run.status_code == 200
    comparison = run.json()["comparison"]
    assert comparison["optimized"]["solver"]["solver"] == "PuLP/CBC"
    assert comparison["optimized"]["input_snapshot"]["workspace_id"] == "urbanbrew-cafe-v1"
    assert comparison["baseline"]["solver"]["solver"] == "deterministic-manual-baseline"
    assert comparison["improvements"]["cost_saved"] == (
        comparison["baseline"]["metrics"]["total_labor_cost"]
        - comparison["optimized"]["metrics"]["total_labor_cost"]
    )
    assert client.post("/api/v1/demo/reset").json() == {"reset": True}
    assert client.get("/api/v1/demo/comparison").json() == {
        "has_comparison": False, "comparison": None,
    }
    assert client.get("/api/v1/employees").json()[0]["id"] == employee["id"]
    assert client.get("/api/v1/schedule").json()["schedule"]["id"] == normal_result["schedule_id"]


def test_workspace_comparison_requires_current_schedule_and_is_invalidated_on_replacement(client):
    assert client.post("/api/v1/comparison").status_code == 409
    employee, first = _seed_normal_schedule(client)
    comparison = client.post("/api/v1/comparison").json()["comparison"]
    assert comparison["optimized"]["id"] == first["schedule_id"]
    assert client.get("/api/v1/comparison").json()["has_comparison"] is True
    client.patch(f"/api/v1/employees/{employee['id']}", json={"hourly_pay": 25})
    client.post("/api/v1/optimize", json={
        "start_date": "2026-10-05", "end_date": "2026-10-05",
    })
    assert client.get("/api/v1/comparison").json()["has_comparison"] is False


def test_demo_comparison_survives_app_restart_and_reset_keeps_it_isolated(database_path):
    settings = Settings(database_path, ("http://localhost:5176",), "Test", "", "Asia/Kolkata", "INR")
    with TestClient(create_app(settings)) as client:
        client.post("/api/v1/demo/run")
        saved_id = client.get("/api/v1/demo/comparison").json()["comparison"]["id"]
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/v1/demo/comparison").json()["comparison"]["id"] == saved_id
        assert client.get("/api/v1/employees").json() == []
