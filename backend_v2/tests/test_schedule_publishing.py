from concurrent.futures import ThreadPoolExecutor

from app.core.config import Settings
from app.main import create_app
from fastapi.testclient import TestClient


def _seed_employee(client: TestClient) -> dict:
    response = client.post(
        "/api/v1/employees",
        json={"name": "Rahul", "role": "Barista", "skills": [], "hourly_pay": 20},
    )
    assert response.status_code == 201
    return response.json()


def _seed_shift(client: TestClient, shift_date: str = "2026-10-20") -> dict:
    response = client.post(
        "/api/v1/shifts",
        json={
            "name": "Morning",
            "shift_date": shift_date,
            "start_time": "09:00",
            "end_time": "13:00",
            "required_role": "Barista",
        },
    )
    assert response.status_code == 201
    shift = response.json()
    requirement = client.post(
        "/api/v1/requirements",
        json={"shift_id": shift["id"], "min_employees": 1},
    )
    assert requirement.status_code == 201
    return shift


def test_schedule_publication_is_explicit_versioned_and_idempotent(client):
    _seed_employee(client)
    _seed_shift(client)
    generated = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    schedule_id = generated["schedule_id"]

    assert client.get("/api/v1/schedule/published").json() == {
        "has_published": False,
        "publication": None,
    }
    published = client.post(
        "/api/v1/schedule/publish",
        json={"schedule_id": schedule_id},
    )
    assert published.status_code == 200
    publication = published.json()["publication"]
    assert publication["version"]["version"] == 1
    assert publication["version"]["schedule_id"] == schedule_id
    assert publication["version"]["published_by_name"] == "Local development"
    assert published.json()["already_published"] is False

    repeated = client.post(
        "/api/v1/schedule/publish",
        json={"schedule_id": schedule_id},
    )
    assert repeated.status_code == 200
    assert repeated.json()["already_published"] is True
    assert repeated.json()["publication"]["version"]["id"] == publication["version"]["id"]
    assert len(client.get("/api/v1/schedule/versions").json()) == 1


def test_concurrent_publication_is_serialized_and_idempotent(client):
    _seed_employee(client)
    _seed_shift(client)
    generated = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    schedule_id = generated["schedule_id"]
    repository = client.app.state.schedule_repository

    def publish():
        return repository.publish_current(schedule_id, None, "Concurrent test")

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: publish(), range(2)))

    assert sorted(result.already_published for result in results) == [False, True]
    assert [item["version"] for item in client.get("/api/v1/schedule/versions").json()] == [1]


def test_new_generated_schedule_does_not_replace_publication_until_published(client):
    _seed_employee(client)
    _seed_shift(client)
    first = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    client.post("/api/v1/schedule/publish", json={"schedule_id": first["schedule_id"]})

    _seed_shift(client, "2026-10-21")
    second = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    assert second["schedule_id"] != first["schedule_id"]
    current_publication = client.get("/api/v1/schedule/published").json()["publication"]
    assert current_publication["version"]["version"] == 1
    assert current_publication["version"]["schedule_id"] == first["schedule_id"]

    second_published = client.post(
        "/api/v1/schedule/publish",
        json={"schedule_id": second["schedule_id"]},
    )
    assert second_published.status_code == 200
    assert second_published.json()["publication"]["version"]["version"] == 2
    assert [item["version"] for item in client.get("/api/v1/schedule/versions").json()] == [2, 1]
    assert client.get("/api/v1/schedule/versions/1").json()["schedule"]["id"] == first["schedule_id"]


def test_draft_diff_explains_reassignment_and_task_impact(client):
    primary = _seed_employee(client)
    replacement = client.post(
        "/api/v1/employees",
        json={"name": "Priya", "role": "Barista", "skills": [], "hourly_pay": 30},
    ).json()
    shift = _seed_shift(client)
    task = client.post(
        "/api/v1/tasks",
        json={
            "title": "Open cafe",
            "task_date": shift["shift_date"],
            "start_time": "08:00",
            "end_time": "09:00",
            "employee_id": primary["id"],
            "criticality": "high",
        },
    )
    assert task.status_code == 201
    first = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    client.post("/api/v1/schedule/publish", json={"schedule_id": first["schedule_id"]})

    leave = client.post(
        "/api/v1/leave",
        json={
            "employee_id": primary["id"],
            "start_date": "2026-10-20",
            "end_date": "2026-10-20",
            "category": "sick",
        },
    ).json()
    assert client.post(f"/api/v1/leave/{leave['id']}/approve").status_code == 200
    reoptimized = client.post("/api/v1/reoptimize")
    assert reoptimized.status_code == 200

    diff = client.get("/api/v1/schedule/diff")
    assert diff.status_code == 200
    body = diff.json()
    assert body["from_reference"]["version"] == 1
    assert body["to_reference"]["label"] == "Current draft"
    assert any(item["change_type"] == "employee_replaced" for item in body["changes"])
    assert body["task_impacts"][0]["task_id"] == task.json()["id"]
    assert body["task_impacts"][0]["requires_review"] is True
    assert "remains assigned" in body["task_impacts"][0]["explanation"]


def test_version_diff_compares_published_snapshots(client):
    _seed_employee(client)
    _seed_shift(client)
    first = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    client.post("/api/v1/schedule/publish", json={"schedule_id": first["schedule_id"]})
    _seed_shift(client, "2026-10-21")
    second = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    client.post("/api/v1/schedule/publish", json={"schedule_id": second["schedule_id"]})

    diff = client.get("/api/v1/schedule/versions/2/diff", params={"against_version": 1})
    assert diff.status_code == 200
    assert diff.json()["from_reference"]["version"] == 1
    assert diff.json()["to_reference"]["version"] == 2
    assert any(item["change_type"] == "assignment_added" for item in diff.json()["changes"])


def test_stale_schedule_cannot_be_published(client):
    employee = _seed_employee(client)
    _seed_shift(client)
    generated = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    client.patch(f"/api/v1/employees/{employee['id']}", json={"hourly_pay": 25})

    response = client.post(
        "/api/v1/schedule/publish",
        json={"schedule_id": generated["schedule_id"]},
    )
    assert response.status_code == 409
    assert client.get("/api/v1/schedule/published").json()["has_published"] is False


def test_publication_survives_restart(database_path):
    settings = Settings(
        database_path=database_path,
        cors_origins=("http://localhost:5173",),
        default_workspace_name="Publication Test",
        default_workspace_location="",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
    )
    with TestClient(create_app(settings)) as first_client:
        _seed_employee(first_client)
        _seed_shift(first_client)
        generated = first_client.post(
            "/api/v1/optimize",
            json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
        ).json()
        first_client.post(
            "/api/v1/schedule/publish",
            json={"schedule_id": generated["schedule_id"]},
        )

    with TestClient(create_app(settings)) as restarted_client:
        published = restarted_client.get("/api/v1/schedule/published").json()
        assert published["has_published"] is True
        assert published["publication"]["version"]["version"] == 1


def test_published_schedule_can_be_exported_as_csv(client):
    employee = _seed_employee(client)
    _seed_shift(client)
    generated = client.post(
        "/api/v1/optimize",
        json={"start_date": "2026-10-20", "end_date": "2026-10-26"},
    ).json()
    client.post("/api/v1/schedule/publish", json={"schedule_id": generated["schedule_id"]})

    response = client.get("/api/v1/schedule/published/export")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "attachment" in response.headers["content-disposition"]
    assert "Rahul" in response.text
    assert employee["id"] in response.text
