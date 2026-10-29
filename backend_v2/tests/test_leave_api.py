from app.optimizer.eligibility import leave_blocks_shift
from app.models.domain import DatedShift
from app.models.leave import LeaveRequest
from app.core.config import Settings
from app.main import create_app
from fastapi.testclient import TestClient
from app.models.domain import Employee, SchedulingRules, StaffingRequirement
from app.optimizer.model import Assignment, LeaveConstraint, OptimizationInput
from app.optimizer.validation import validate_assignments


def _employee(client, name: str, pay: int):
    response = client.post("/api/v1/employees", json={
        "name": name, "role": "Barista", "skills": ["barista"], "hourly_pay": pay,
        "max_weekly_hours": 24,
    })
    assert response.status_code == 201
    return response.json()


def _single_shift_schedule(client, employees):
    shift = client.post("/api/v1/shifts", json={
        "name": "Morning", "shift_date": "2026-10-09",
        "start_time": "07:00", "end_time": "11:00",
    }).json()
    client.post("/api/v1/requirements", json={"shift_id": shift["id"], "min_employees": 1})
    response = client.post("/api/v1/optimize", json={
        "start_date": "2026-10-05", "end_date": "2026-10-11",
    })
    assert response.json()["status"] == "optimal"
    return shift, response.json()


def _leave(client, employee_id, **fields):
    response = client.post("/api/v1/leave", json={
        "employee_id": employee_id,
        "start_date": "2026-10-09",
        "end_date": "2026-10-09",
        "period": "full_day",
        "category": "personal",
        "reason": "appointment",
        **fields,
    })
    assert response.status_code == 201
    return response.json()


def test_leave_creation_validates_employee_and_keeps_new_requests_pending(client):
    invalid = client.post("/api/v1/leave", json={
        "employee_id": "missing", "start_date": "2026-10-09", "end_date": "2026-10-09",
        "category": "personal",
    })
    assert invalid.status_code == 422
    employee = _employee(client, "Priya", 100)
    request = _leave(client, employee["id"])
    assert request["status"] == "pending"
    assert request["submitted_by"] == {
        "user_id": None,
        "name": "Local development",
        "role": "local-development",
    }
    assert [item["id"] for item in client.get("/api/v1/leave").json()] == [request["id"]]


def test_pending_leave_does_not_change_schedule_feasibility_or_staleness(client):
    primary = _employee(client, "Priya", 100)
    _, _ = _single_shift_schedule(client, [primary])
    request = _leave(client, primary["id"])
    assert request["status"] == "pending"
    assert client.get("/api/v1/schedule").json()["is_stale"] is False


def test_leave_impact_lists_scheduled_shift_and_eligible_replacement(client):
    primary = _employee(client, "Priya", 100)
    replacement = _employee(client, "Rahul", 150)
    shift, schedule = _single_shift_schedule(client, [primary, replacement])
    assert schedule["assignments"][0]["employee_id"] == primary["id"]
    request = _leave(client, primary["id"])
    impact = client.get(f"/api/v1/leave/{request['id']}/impact").json()
    assert impact["risk_level"] == "medium"
    assert impact["impacted_shifts"][0]["shift_id"] == shift["id"]
    candidates = impact["impacted_shifts"][0]["candidates"]
    assert any(item["employee_id"] == replacement["id"] and item["qualified"] for item in candidates)


def test_approval_stales_schedule_and_reoptimization_returns_real_assignment_diff(client):
    primary = _employee(client, "Priya", 100)
    replacement = _employee(client, "Rahul", 150)
    _, original = _single_shift_schedule(client, [primary, replacement])
    request = _leave(client, primary["id"])
    approved = client.post(f"/api/v1/leave/{request['id']}/approve", json={"note": "Approved"})
    assert approved.status_code == 200
    assert approved.json()["status"] == "approved"
    assert client.get("/api/v1/schedule").json()["is_stale"] is True

    diff = client.post("/api/v1/reoptimize").json()
    assert diff["status"] == "optimal"
    assert diff["stored_as_current"] is True
    assert diff["before_schedule_id"] == original["schedule_id"]
    assert diff["after_schedule_id"] != original["schedule_id"]
    assert diff["assignments_removed"][0]["employee_id"] == primary["id"]
    assert diff["assignments_added"][0]["employee_id"] == replacement["id"]
    assert client.get("/api/v1/schedule").json()["is_stale"] is False
    assert client.get("/api/v1/schedule").json()["schedule"]["input_snapshot"]["leave_requests"][0]["id"] == request["id"]


def test_leave_impact_includes_assigned_task(client):
    employee = _employee(client, "Priya", 100)
    _single_shift_schedule(client, [employee])
    task_response = client.post("/api/v1/tasks", json={
        "title": "Open cafe", "task_date": "2026-10-09", "start_time": "08:00",
        "end_time": "09:00", "employee_id": employee["id"], "criticality": "high",
    })
    assert task_response.status_code == 201
    request = _leave(client, employee["id"], period="morning")
    impact = client.get(f"/api/v1/leave/{request['id']}/impact").json()
    assert [task["task_id"] for task in impact["impacted_tasks"]] == [task_response.json()["id"]]


def test_infeasible_reoptimization_preserves_last_valid_schedule(client):
    employee = _employee(client, "Priya", 100)
    _, original = _single_shift_schedule(client, [employee])
    request = _leave(client, employee["id"])
    client.post(f"/api/v1/leave/{request['id']}/approve")

    result = client.post("/api/v1/reoptimize").json()
    assert result["status"] == "infeasible"
    assert result["stored_as_current"] is False
    assert result["after_schedule_id"] is None
    current = client.get("/api/v1/schedule").json()
    assert current["schedule"]["id"] == original["schedule_id"]
    assert current["is_stale"] is True


def test_leave_decision_is_one_way(client):
    employee = _employee(client, "Priya", 100)
    request = _leave(client, employee["id"])
    assert client.post(f"/api/v1/leave/{request['id']}/reject").json()["status"] == "rejected"
    assert client.post(f"/api/v1/leave/{request['id']}/approve").status_code == 409


def test_leave_requests_survive_application_restart(database_path):
    settings = Settings(database_path, ("http://localhost:5176",), "Test", "", "Asia/Kolkata", "INR")
    with TestClient(create_app(settings)) as first:
        employee = _employee(first, "Priya", 100)
        request = _leave(first, employee["id"])
        request_id = request["id"]
    with TestClient(create_app(settings)) as restarted:
        assert restarted.get(f"/api/v1/leave/{request_id}").json()["status"] == "pending"


def test_half_day_leave_blocks_only_overlapping_shift_period():
    leave = LeaveRequest(
        id="leave-test", employee_id="e1", start_date="2026-10-09", end_date="2026-10-09",
        period="morning", category="personal", status="approved",
        created_at="2026-10-01T00:00:00Z", updated_at="2026-10-01T00:00:00Z",
    )
    morning = DatedShift(id="morning", name="Morning", shift_date="2026-10-09",
                         start_time="07:00", end_time="11:00")
    evening = DatedShift(id="evening", name="Evening", shift_date="2026-10-09",
                         start_time="14:00", end_time="18:00")
    assert leave_blocks_shift(leave, morning) is True
    assert leave_blocks_shift(leave, evening) is False


def test_independent_validator_rejects_assignment_during_approved_leave():
    employee = Employee(id="e1", name="Priya", role="Barista", skills=[], hourly_pay=100)
    shift = DatedShift(id="s1", name="Morning", shift_date="2026-10-09",
                       start_time="07:00", end_time="11:00")
    requirement = StaffingRequirement(id="r1", shift_id="s1", min_employees=1)
    data = OptimizationInput(
        employees=[employee], shifts=[shift], requirements=[requirement], rules=SchedulingRules(),
        leave_requests=[LeaveConstraint(
            employee_id="e1", start_date="2026-10-09", end_date="2026-10-09",
            period="full_day", status="approved",
        )],
    )
    errors = validate_assignments(data, [Assignment(employee_id="e1", shift_id="s1", assigned_date="2026-10-09")])
    assert any("approved leave" in item for item in errors)
