def test_workspace_is_initialized_with_configured_defaults(client):
    response = client.get("/api/v1/workspace")

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == "default"
    assert body["name"] == "OptiShift Test Workspace"
    assert body["location"] == "Mumbai"
    assert body["timezone"] == "Asia/Kolkata"
    assert body["currency"] == "INR"
    assert body["created_at"] == body["updated_at"]


def test_workspace_patch_updates_only_supplied_fields(client):
    original = client.get("/api/v1/workspace").json()
    response = client.patch(
        "/api/v1/workspace", json={"name": "UrbanBrew Café", "location": "Pune"}
    )

    assert response.status_code == 200
    updated = response.json()
    assert updated["name"] == "UrbanBrew Café"
    assert updated["location"] == "Pune"
    assert updated["timezone"] == original["timezone"]
    assert updated["currency"] == original["currency"]
    assert updated["updated_at"] >= original["updated_at"]


def test_workspace_rejects_invalid_or_unknown_fields(client):
    invalid_value = client.patch("/api/v1/workspace", json={"name": ""})
    unknown_field = client.patch("/api/v1/workspace", json={"store_code": "A1"})

    assert invalid_value.status_code == 422
    assert unknown_field.status_code == 422


def test_workspace_is_persisted_when_app_restarts(client, database_path):
    client.patch("/api/v1/workspace", json={"name": "Persistent Café"})

    from app.core.config import Settings
    from app.main import create_app
    from fastapi.testclient import TestClient

    settings = Settings(
        database_path=database_path,
        cors_origins=("http://localhost:5176",),
        default_workspace_name="Should not replace persisted value",
        default_workspace_location="",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
    )
    restarted_app = create_app(settings)
    with TestClient(restarted_app) as restarted_client:
        response = restarted_client.get("/api/v1/workspace")

    assert response.status_code == 200
    assert response.json()["name"] == "Persistent Café"
