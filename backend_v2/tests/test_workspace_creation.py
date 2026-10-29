from fastapi.testclient import TestClient

from app.core.config import Settings
from app.data.database import connection as open_connection
from app.main import create_app


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _bootstrap_owner(client: TestClient) -> tuple[dict[str, str], dict[str, object]]:
    response = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Workspace Owner",
            "password": "correct horse battery staple",
        },
    )
    assert response.status_code == 201
    body = response.json()
    return _auth_headers(body["access_token"]), body


def test_workspace_creation_requires_an_authenticated_caller(client):
    response = client.post(
        "/api/v1/auth/workspaces",
        json={"name": "Unauthenticated Workspace"},
    )

    assert response.status_code == 401


def test_workspace_creation_provisions_owner_defaults_empty_data_and_audit(client):
    headers, owner = _bootstrap_owner(client)

    response = client.post(
        "/api/v1/auth/workspaces",
        headers=headers,
        json={
            "name": "Pune Clinic",
            "location": "Pune",
            "timezone": "Asia/Kolkata",
            "currency": "INR",
        },
    )

    assert response.status_code == 201
    created = response.json()
    workspace = created["workspace"]
    membership = created["membership"]
    workspace_id = workspace["id"]
    assert workspace["name"] == "Pune Clinic"
    assert membership["workspace_id"] == workspace_id
    assert membership["user_id"] == owner["user"]["id"]
    assert membership["role"] == "owner"
    assert membership["status"] == "active"

    workspace_headers = {**headers, "X-OptiShift-Workspace": workspace_id}
    members = client.get("/api/v1/workspace/members", headers=workspace_headers)
    assert members.status_code == 200
    assert members.json()[0]["membership"]["role"] == "owner"
    assert members.json()[0]["user"]["id"] == owner["user"]["id"]
    assert client.get("/api/v1/rules", headers=workspace_headers).json() == {
        "default_max_weekly_hours": 40.0,
        "max_hours_per_day": 8.0,
        "minimum_rest_hours": 12.0,
        "max_shifts_per_day": 1,
        "allow_overtime": False,
        "rotate_weekends": True,
        "honor_preferences": True,
        "weights": {
            "labor_cost": 1.0,
            "extra_hours": 10.0,
            "preference": 0.0,
            "balance": 0.5,
        },
    }
    retention = client.get("/api/v1/retention", headers=workspace_headers).json()
    assert retention["workspace_id"] == workspace_id
    assert retention["audit_event_days"] == 365
    assert retention["schedule_run_days"] == 365
    assert retention["leave_request_days"] == 730
    assert client.get("/api/v1/employees", headers=workspace_headers).json() == []
    assert client.get("/api/v1/shift-templates", headers=workspace_headers).json() == []
    assert client.get("/api/v1/shifts", headers=workspace_headers).json() == []
    assert client.get("/api/v1/requirements", headers=workspace_headers).json() == []
    assert client.get("/api/v1/tasks", headers=workspace_headers).json() == []
    assert client.get("/api/v1/leave", headers=workspace_headers).json() == []

    activity = client.get("/api/v1/activity", headers=workspace_headers)
    assert activity.status_code == 200
    creation_events = [event for event in activity.json() if event["action"] == "workspace.created"]
    assert len(creation_events) == 1
    assert creation_events[0]["workspace_id"] == workspace_id
    assert creation_events[0]["resource_id"] == workspace_id
    assert creation_events[0]["actor_id"] == owner["user"]["id"]


def test_workspace_creation_does_not_cross_workspace_scope(client):
    headers, _ = _bootstrap_owner(client)
    employee = client.post(
        "/api/v1/employees",
        headers=headers,
        json={
            "name": "Default Employee",
            "role": "Technician",
            "skills": [],
            "hourly_pay": 100,
            "max_weekly_hours": 40,
        },
    ).json()
    created = client.post(
        "/api/v1/auth/workspaces",
        headers=headers,
        json={"name": "Second Workspace"},
    ).json()
    second_headers = {**headers, "X-OptiShift-Workspace": created["workspace"]["id"]}

    assert client.get("/api/v1/employees", headers=second_headers).json() == []
    assert client.get(
        f"/api/v1/employees/{employee['id']}", headers=second_headers
    ).status_code == 404
    assert client.get(
        "/api/v1/employees", headers={**headers, "X-OptiShift-Workspace": "not-a-member"}
    ).status_code == 401
    assert client.get("/api/v1/auth/workspaces", headers=second_headers).status_code == 200
    assert client.get("/api/v1/employees", headers=headers).json()[0]["id"] == employee["id"]


def test_workspace_creation_rolls_back_when_initialization_fails(database_path):
    settings = Settings(
        database_path=database_path,
        cors_origins=("http://localhost:5176",),
        default_workspace_name="OptiShift Test Workspace",
        default_workspace_location="Mumbai",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
    )
    app = create_app(settings)
    with TestClient(app, raise_server_exceptions=False) as isolated_client:
        headers, _ = _bootstrap_owner(isolated_client)
        with open_connection(database_path) as connection:
            if isinstance(database_path, str):
                connection.execute(
                    """CREATE FUNCTION fail_workspace_creation_audit() RETURNS trigger
                       LANGUAGE plpgsql AS $$
                       BEGIN
                         IF NEW.action = 'workspace.created' THEN
                           RAISE EXCEPTION 'forced workspace initialization failure';
                         END IF;
                         RETURN NEW;
                       END;
                       $$"""
                )
                connection.execute(
                    """CREATE TRIGGER fail_workspace_creation_audit
                       BEFORE INSERT ON audit_events
                       FOR EACH ROW EXECUTE FUNCTION fail_workspace_creation_audit()"""
                )
            else:
                connection.execute(
                    """CREATE TRIGGER fail_workspace_creation_audit
                       BEFORE INSERT ON audit_events
                       WHEN NEW.action = 'workspace.created'
                       BEGIN SELECT RAISE(ABORT, 'forced workspace initialization failure'); END"""
                )

        response = isolated_client.post(
            "/api/v1/auth/workspaces",
            headers=headers,
            json={"name": "Should Roll Back"},
        )
        assert response.status_code == 500

    with open_connection(database_path) as connection:
        assert connection.execute(
            "SELECT COUNT(*) AS count FROM workspaces WHERE name = 'Should Roll Back'"
        ).fetchone()["count"] == 0
        assert connection.execute(
            """SELECT COUNT(*) AS count FROM workspace_memberships memberships
               JOIN workspaces ON workspaces.id = memberships.workspace_id
               WHERE workspaces.name = 'Should Roll Back'"""
        ).fetchone()["count"] == 0
        assert connection.execute(
            """SELECT COUNT(*) AS count FROM scheduling_rules rules
               JOIN workspaces ON workspaces.id = rules.workspace_id
               WHERE workspaces.name = 'Should Roll Back'"""
        ).fetchone()["count"] == 0
        assert connection.execute(
            """SELECT COUNT(*) AS count FROM retention_policies policies
               JOIN workspaces ON workspaces.id = policies.workspace_id
               WHERE workspaces.name = 'Should Roll Back'"""
        ).fetchone()["count"] == 0
