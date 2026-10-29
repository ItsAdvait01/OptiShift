from fastapi.testclient import TestClient

from app.core.config import Settings
from app.data.database import connection as open_connection
from app.main import create_app


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_strict_mode_rejects_unauthenticated_workspace_requests(database_path):
    settings = Settings(
        database_path=database_path,
        cors_origins=("http://localhost:5176",),
        default_workspace_name="Strict Test Workspace",
        default_workspace_location="Mumbai",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
        auth_required=True,
    )
    app = create_app(settings)
    with TestClient(app) as strict_client:
        response = strict_client.get("/api/v1/employees")
    assert response.status_code == 401


def test_owner_bootstrap_login_invite_roles_and_logout(client):
    bootstrap = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Workspace Owner",
            "password": "correct horse battery staple",
        },
    )
    assert bootstrap.status_code == 201
    owner = bootstrap.json()
    owner_headers = _auth_headers(owner["access_token"])

    assert client.get("/api/v1/auth/me", headers=owner_headers).json()["user"]["email"] == "owner@example.com"
    assert client.get("/api/v1/employees", headers=owner_headers).status_code == 200

    invitation = client.post(
        "/api/v1/workspace/invitations",
        headers=owner_headers,
        json={"email": "manager@example.com", "role": "manager"},
    )
    assert invitation.status_code == 201
    invitation_body = invitation.json()
    assert "invitation_token" in invitation_body

    accepted = client.post(
        f"/api/v1/auth/invitations/{invitation_body['invitation_token']}/accept",
        json={"display_name": "Workspace Manager", "password": "manager password"},
    )
    assert accepted.status_code == 200
    manager = accepted.json()
    manager_headers = _auth_headers(manager["access_token"])
    assert manager["membership"]["role"] == "manager"

    denied = client.post(
        "/api/v1/workspace/invitations",
        headers=manager_headers,
        json={"email": "employee@example.com", "role": "employee"},
    )
    assert denied.status_code == 403

    members = client.get("/api/v1/workspace/members", headers=owner_headers)
    assert members.status_code == 200
    assert {item["user"]["email"] for item in members.json()} == {
        "owner@example.com",
        "manager@example.com",
    }

    assert client.post("/api/v1/auth/logout", headers=manager_headers).status_code == 204
    assert client.get("/api/v1/employees", headers=manager_headers).status_code == 401


def test_invitation_is_single_use_and_activity_identifies_authenticated_actor(client):
    owner = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Owner",
            "password": "correct horse battery staple",
        },
    ).json()
    headers = _auth_headers(owner["access_token"])
    invitation = client.post(
        "/api/v1/workspace/invitations",
        headers=headers,
        json={"email": "manager@example.com", "role": "manager"},
    ).json()
    accept_path = f"/api/v1/auth/invitations/{invitation['invitation_token']}/accept"
    assert client.post(
        accept_path,
        json={"display_name": "Manager", "password": "manager password"},
    ).status_code == 200
    assert client.post(
        accept_path,
        json={"display_name": "Manager Again", "password": "manager password"},
    ).status_code == 404

    event = client.get("/api/v1/activity", headers=headers)
    assert event.status_code == 200
    actions = {item["action"] for item in event.json()}
    assert "account.bootstrapped" in actions
    assert "member.invited" in actions
    assert all("password" not in item["metadata"] for item in event.json())


def test_employee_role_cannot_access_manager_operational_routes(client):
    owner = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Owner",
            "password": "correct horse battery staple",
        },
    ).json()
    owner_headers = _auth_headers(owner["access_token"])
    invite = client.post(
        "/api/v1/workspace/invitations",
        headers=owner_headers,
        json={"email": "employee@example.com", "role": "employee"},
    ).json()
    employee = client.post(
        f"/api/v1/auth/invitations/{invite['invitation_token']}/accept",
        json={"display_name": "Employee", "password": "employee password"},
    ).json()
    employee_headers = _auth_headers(employee["access_token"])

    assert client.get("/api/v1/employees", headers=employee_headers).status_code == 403
    assert client.get("/api/v1/schedule", headers=employee_headers).status_code == 403
    assert client.get("/api/v1/rules", headers=employee_headers).status_code == 403


def test_workspace_cannot_be_left_without_an_active_owner(client):
    owner = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Owner",
            "password": "correct horse battery staple",
        },
    ).json()
    headers = _auth_headers(owner["access_token"])
    membership_id = owner["membership"]["id"]
    response = client.patch(
        f"/api/v1/workspace/members/{membership_id}/role",
        headers=headers,
        json={"role": "manager"},
    )
    assert response.status_code == 409


def test_workspace_selector_requires_a_membership_and_scopes_requests(client, database_path):
    owner = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Owner",
            "password": "correct horse battery staple",
        },
    ).json()
    with open_connection(database_path) as connection:
        connection.execute(
            """INSERT INTO workspaces
               (id, name, location, timezone, currency, created_at, updated_at)
               VALUES ('workspace-2', 'Second Workspace', 'Pune', 'Asia/Kolkata', 'INR',
                       '2026-10-01T00:00:00+00:00', '2026-10-01T00:00:00+00:00')"""
        )
        connection.execute(
            """INSERT INTO workspace_memberships
               (id, workspace_id, user_id, role, status, created_at, updated_at)
               VALUES ('membership-2', 'workspace-2', ?, 'manager', 'active',
                       '2026-10-01T00:00:00+00:00', '2026-10-01T00:00:00+00:00')""",
            (owner["user"]["id"],),
        )
        connection.commit()

    headers = _auth_headers(owner["access_token"])
    workspaces = client.get("/api/v1/auth/workspaces", headers=headers)
    assert workspaces.status_code == 200
    assert {item["workspace"]["name"] for item in workspaces.json()} == {
        "OptiShift Test Workspace",
        "Second Workspace",
    }
    assert {item["membership"]["role"] for item in workspaces.json()} == {"owner", "manager"}

    headers["X-OptiShift-Workspace"] = "workspace-2"
    workspace = client.get("/api/v1/workspace", headers=headers)
    assert workspace.status_code == 200
    assert workspace.json()["id"] == "workspace-2"
    assert workspace.json()["name"] == "Second Workspace"
    assert client.get("/api/v1/employees", headers=headers).json() == []

    headers["X-OptiShift-Workspace"] = "workspace-not-member"
    assert client.get("/api/v1/workspace", headers=headers).status_code == 401


def test_employee_link_and_self_service_are_scoped_to_the_linked_record(client):
    owner = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Owner",
            "password": "correct horse battery staple",
        },
    ).json()
    owner_headers = _auth_headers(owner["access_token"])
    invitation = client.post(
        "/api/v1/workspace/invitations",
        headers=owner_headers,
        json={"email": "employee@example.com", "role": "employee"},
    ).json()
    employee_account = client.post(
        f"/api/v1/auth/invitations/{invitation['invitation_token']}/accept",
        json={"display_name": "Employee Account", "password": "employee password"},
    ).json()
    employee_headers = _auth_headers(employee_account["access_token"])

    employee = client.post(
        "/api/v1/employees",
        headers=owner_headers,
        json={
            "name": "Linked Employee",
            "role": "Technician",
            "skills": ["triage"],
            "hourly_pay": 100,
            "max_weekly_hours": 40,
        },
    ).json()
    linked = client.post(
        f"/api/v1/employees/{employee['id']}/link",
        headers=owner_headers,
        json={"user_id": employee_account["user"]["id"]},
    )
    assert linked.status_code == 200
    assert linked.json()["user_id"] == employee_account["user"]["id"]

    own = client.get("/api/v1/me/employee", headers=employee_headers)
    assert own.status_code == 200
    assert own.json()["id"] == employee["id"]
    assert client.get("/api/v1/employees", headers=employee_headers).status_code == 403
    assert client.patch(
        "/api/v1/me/employee/availability",
        headers=employee_headers,
        json={
            "availability": [
                {"day_of_week": 3, "start_time": "10:00", "end_time": "18:00"}
            ]
        },
    ).json()["availability"][0]["day_of_week"] == 3

    shift = client.post(
        "/api/v1/shifts",
        headers=owner_headers,
        json={
            "name": "Thursday shift",
            "shift_date": "2026-10-08",
            "start_time": "10:00",
            "end_time": "14:00",
            "required_role": "Technician",
        },
    ).json()
    client.post(
        "/api/v1/requirements",
        headers=owner_headers,
        json={"shift_id": shift["id"], "min_employees": 1},
    )
    generated = client.post(
        "/api/v1/optimize",
        headers=owner_headers,
        json={"start_date": "2026-10-08", "end_date": "2026-10-08"},
    )
    assert generated.status_code == 200
    published = client.post(
        "/api/v1/schedule/publish",
        headers=owner_headers,
        json={"schedule_id": generated.json()["schedule_id"]},
    )
    assert published.status_code == 200

    own_schedule = client.get("/api/v1/me/schedule", headers=employee_headers)
    assert own_schedule.status_code == 200
    assert all(item["employee_id"] == employee["id"] for item in own_schedule.json()["assignments"])
    assert {item["id"] for item in own_schedule.json()["shifts"]} == {shift["id"]}

    manager_recorded = client.post(
        "/api/v1/leave",
        headers=owner_headers,
        json={
            "employee_id": employee["id"],
            "start_date": "2026-10-09",
            "end_date": "2026-10-09",
            "category": "personal",
        },
    )
    assert manager_recorded.status_code == 201
    assert manager_recorded.json()["submitted_by"] == {
        "user_id": owner["user"]["id"],
        "name": "Owner",
        "role": "owner",
    }

    own_leave = client.post(
        "/api/v1/me/leave",
        headers=employee_headers,
        json={
            "start_date": "2026-10-08",
            "end_date": "2026-10-08",
            "category": "personal",
            "reason": "Personal appointment",
        },
    )
    assert own_leave.status_code == 201
    assert own_leave.json()["employee_id"] == employee["id"]
    assert own_leave.json()["submitted_by"] == {
        "user_id": employee_account["user"]["id"],
        "name": "Employee Account",
        "role": "employee",
    }
    assert client.get("/api/v1/me/leave", headers=employee_headers).json()[0]["id"] == own_leave.json()["id"]

    unlinked = client.delete(
        f"/api/v1/employees/{employee['id']}/link",
        headers=owner_headers,
    )
    assert unlinked.status_code == 200
    assert client.get("/api/v1/me/employee", headers=employee_headers).status_code == 403
