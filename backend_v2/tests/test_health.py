def test_health_reports_api_liveness(client):
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "service": "OptiShift API",
        "version": "2.0.0",
    }


def test_readiness_reports_database_and_migration_state(client, database_path):
    response = client.get("/ready")

    assert response.status_code == 200
    expected = {
        "status": "ready",
    }
    if isinstance(database_path, str):
        expected.update(database="postgresql", migrations=["001_initial"])
    else:
        expected.update(database="sqlite", migrations=[])
    assert response.json() == expected


def test_api_sets_baseline_security_headers(client):
    response = client.get("/health")

    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert response.headers["content-security-policy"] == (
        "default-src 'none'; frame-ancestors 'none'"
    )


def test_cors_is_limited_to_configured_origins(client):
    allowed = client.options(
        "/api/v1/workspace",
        headers={
            "Origin": "http://localhost:5176",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization",
        },
    )
    assert allowed.status_code == 200
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5176"

    rejected = client.options(
        "/api/v1/workspace",
        headers={
            "Origin": "https://not-allowed.example",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert "access-control-allow-origin" not in rejected.headers
