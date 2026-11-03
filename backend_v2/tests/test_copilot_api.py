def _owner(client):
    response = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "owner@example.com",
            "display_name": "Owner",
            "password": "correct horse battery staple",
        },
    )
    assert response.status_code == 201
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_copilot_interprets_without_mutating_rules_or_directives(client):
    headers = _owner(client)
    before = client.get("/api/v1/rules", headers=headers).json()

    response = client.post(
        "/api/v1/copilot/interpret",
        headers=headers,
        json={"text": "No overtime this week"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ready"
    assert body["directive"]["directive_type"] == "allow_overtime"
    assert body["directive"]["value"] is False
    assert client.get("/api/v1/rules", headers=headers).json() == before
    assert client.get("/api/v1/copilot/directives", headers=headers).json() == []


def test_copilot_requires_clarification_for_unsupported_or_ambiguous_input(client):
    headers = _owner(client)
    missing_scope = client.post(
        "/api/v1/copilot/interpret",
        headers=headers,
        json={"text": "No overtime"},
    )
    assert missing_scope.status_code == 200
    assert missing_scope.json()["status"] == "needs_clarification"

    unsupported = client.post(
        "/api/v1/copilot/interpret",
        headers=headers,
        json={"text": "Move Rahul to the evening shift this week"},
    )
    assert unsupported.status_code == 200
    assert unsupported.json()["status"] == "unsupported"


def test_confirmed_directive_is_audited_and_affects_next_schedule_snapshot(client):
    headers = _owner(client)
    interpreted = client.post(
        "/api/v1/copilot/interpret",
        headers=headers,
        json={"text": "maximum 6 hours per day from 2026-10-05 to 2026-10-11"},
    ).json()
    confirmed = client.post(
        "/api/v1/copilot/directives",
        headers=headers,
        json={
            "source_text": interpreted["source_text"],
            "directive": interpreted["directive"],
        },
    )
    assert confirmed.status_code == 201
    directive = confirmed.json()
    assert directive["status"] == "active"

    employee = client.post(
        "/api/v1/employees",
        headers=headers,
        json={"name": "Aisha", "role": "Barista", "skills": [], "hourly_pay": 20},
    ).json()
    shift = client.post(
        "/api/v1/shifts",
        headers=headers,
        json={
            "name": "Morning",
            "shift_date": "2026-10-05",
            "start_time": "09:00",
            "end_time": "13:00",
            "required_role": "Barista",
        },
    ).json()
    client.post(
        "/api/v1/requirements",
        headers=headers,
        json={"shift_id": shift["id"], "min_employees": 1},
    )
    generated = client.post(
        "/api/v1/optimize",
        headers=headers,
        json={"start_date": "2026-10-05", "end_date": "2026-10-11"},
    )
    assert generated.status_code == 200
    assert generated.json()["status"] == "optimal"
    snapshot = client.get("/api/v1/schedule", headers=headers).json()["schedule"]["input_snapshot"]
    assert snapshot["temporary_directives"][0]["id"] == directive["id"]
    assert snapshot["rules"]["max_hours_per_day"] == 6

    activity = client.get("/api/v1/activity", headers=headers).json()
    assert any(item["action"] == "copilot.directive_confirmed" for item in activity)


def test_copilot_directive_can_be_revoked(client):
    headers = _owner(client)
    interpreted = client.post(
        "/api/v1/copilot/interpret",
        headers=headers,
        json={"text": "No more than 2 shifts per day on 2026-10-05"},
    ).json()
    directive = client.post(
        "/api/v1/copilot/directives",
        headers=headers,
        json={"source_text": interpreted["source_text"], "directive": interpreted["directive"]},
    ).json()
    revoked = client.delete(
        f"/api/v1/copilot/directives/{directive['id']}",
        headers=headers,
    )
    assert revoked.status_code == 200
    assert revoked.json()["status"] == "revoked"
    assert client.get("/api/v1/copilot/directives", headers=headers).json() == []


def test_employee_csv_import_previews_rows_and_requires_confirmation(client):
    headers = _owner(client)
    content = (
        "employee,position,pay,max_hours,skills,available\n"
        "Rahul,Barista,20,40,barista;cashier,Mon 09:00-17:00;Tue 09:00-17:00\n"
    )
    preview = client.post(
        "/api/v1/copilot/employees/import/preview",
        headers=headers,
        json={"content": content, "source_name": "team.csv"},
    )
    assert preview.status_code == 200
    body = preview.json()
    assert body["status"] == "ready"
    assert body["rows"][0]["name"] == "Rahul"
    assert body["rows"][0]["availability"][0]["day_of_week"] == 0
    assert client.get("/api/v1/employees", headers=headers).json() == []

    confirmed = client.post(
        "/api/v1/copilot/employees/import/confirm",
        headers=headers,
        json={"source_name": "team.csv", "rows": body["rows"]},
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["count"] == 1
    assert confirmed.json()["imported"][0]["name"] == "Rahul"


def test_employee_csv_import_reports_row_errors_without_partial_preview(client):
    headers = _owner(client)
    preview = client.post(
        "/api/v1/copilot/employees/import/preview",
        headers=headers,
        json={
            "content": "name,role,hourly_pay\nGood,Barista,20\nBad,Barista,not-money\n",
            "source_name": "team.csv",
        },
    )
    assert preview.status_code == 200
    assert preview.json()["status"] == "needs_review"
    assert len(preview.json()["rows"]) == 1
    assert "hourly_pay must be a number" in preview.json()["row_errors"][0]
