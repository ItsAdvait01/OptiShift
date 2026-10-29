import pytest

from app.core.config import Settings


def test_business_change_rolls_back_when_audit_write_fails(client, monkeypatch):
    def fail_audit(*args, **kwargs):
        raise RuntimeError("audit sink unavailable")

    monkeypatch.setattr(client.app.state.compliance_repository, "record", fail_audit)

    with pytest.raises(RuntimeError, match="audit sink unavailable"):
        client.post(
            "/api/v1/employees",
            json={
                "name": "Rolled Back Employee",
                "role": "Technician",
                "skills": ["triage"],
                "hourly_pay": 100,
                "max_weekly_hours": 40,
            },
        )

    assert client.get("/api/v1/employees").json() == []


def test_staging_settings_reject_compatibility_auth_and_sqlite():
    settings = Settings(
        database_path="/tmp/optishift.sqlite3",
        database_url=None,
        cors_origins=("http://localhost:5176",),
        default_workspace_name="Staging",
        default_workspace_location="Mumbai",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
        auth_required=False,
        runtime_env="staging",
    )

    with pytest.raises(ValueError, match="strict authentication"):
        settings.validate()


def test_production_settings_reject_wildcard_cors():
    settings = Settings(
        database_path="/tmp/unused.sqlite3",
        database_url="postgresql://app:password@localhost/optishift",
        cors_origins=("*",),
        default_workspace_name="Production",
        default_workspace_location="Mumbai",
        default_workspace_timezone="Asia/Kolkata",
        default_workspace_currency="INR",
        auth_required=True,
        runtime_env="production",
    )

    with pytest.raises(ValueError, match="exact CORS"):
        settings.validate()
