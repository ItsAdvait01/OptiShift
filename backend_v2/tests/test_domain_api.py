def test_employee_and_availability_round_trip(client):
    created = client.post(
        "/api/v1/employees",
        json={
            "name": "  Aisha Patel  ",
            "role": "Barista",
            "skills": ["barista", "cashier", "barista"],
            "hourly_pay": 150,
            "max_weekly_hours": 36,
            "availability": [
                {
                    "day_of_week": 0,
                    "start_time": "07:00",
                    "end_time": "15:30",
                    "preferred_shift_ids": [],
                }
            ],
        },
    )

    assert created.status_code == 201
    employee = created.json()
    assert employee["name"] == "Aisha Patel"
    assert employee["skills"] == ["barista", "cashier"]
    assert employee["availability"] == [
        {
            "day_of_week": 0,
            "start_time": "07:00:00",
            "end_time": "15:30:00",
            "preferred_shift_ids": [],
        }
    ]
    assert client.get(f"/api/v1/employees/{employee['id']}").json() == employee


def test_employee_patch_and_delete_are_soft_deactivation(client):
    employee = client.post(
        "/api/v1/employees",
        json={"name": "Ravi", "role": "Cashier", "hourly_pay": 120},
    ).json()

    updated = client.patch(
        f"/api/v1/employees/{employee['id']}",
        json={"max_weekly_hours": 24, "status": "inactive"},
    )
    assert updated.status_code == 200
    assert updated.json()["max_weekly_hours"] == 24
    assert updated.json()["status"] == "inactive"

    reactivated = client.patch(
        f"/api/v1/employees/{employee['id']}", json={"status": "active"}
    )
    assert reactivated.json()["status"] == "active"
    deactivated = client.delete(f"/api/v1/employees/{employee['id']}")
    assert deactivated.status_code == 200
    assert deactivated.json()["status"] == "inactive"


def test_shift_template_demand_and_staffing_requirement_flow(client):
    template_response = client.post(
        "/api/v1/shift-templates",
        json={
            "name": "Morning",
            "start_time": "07:00",
            "end_time": "15:00",
            "required_role": "Barista",
            "min_employees": 2,
            "required_skills": ["barista"],
        },
    )
    assert template_response.status_code == 201
    template = template_response.json()

    shift_response = client.post(
        "/api/v1/shifts",
        json={
            "template_id": template["id"],
            "name": "Morning",
            "shift_date": "2026-10-05",
            "start_time": "07:00",
            "end_time": "15:00",
            "required_role": "Barista",
        },
    )
    assert shift_response.status_code == 201
    shift = shift_response.json()

    requirement_response = client.get("/api/v1/requirements")
    assert requirement_response.status_code == 200
    assert requirement_response.json() == [
        {
            "id": requirement_response.json()[0]["id"],
            "shift_id": shift["id"],
            "min_employees": 2,
            "required_skills": ["barista"],
            "minimum_roles": {},
            "minimum_skills": {},
        }
    ]
    assert client.get("/api/v1/shifts").json() == [shift]

    removed = client.delete(f"/api/v1/shifts/{shift['id']}")
    assert removed.status_code == 204
    assert client.get("/api/v1/requirements").json() == []


def test_requirements_can_be_created_for_standalone_dated_shifts(client):
    shift = client.post(
        "/api/v1/shifts",
        json={
            "name": "Pop-up",
            "shift_date": "2026-10-05",
            "start_time": "09:00",
            "end_time": "13:00",
        },
    ).json()
    response = client.post(
        "/api/v1/requirements",
        json={
            "shift_id": shift["id"],
            "min_employees": 2,
            "minimum_roles": {"Barista": 1},
            "minimum_skills": {"pos": 1},
        },
    )
    assert response.status_code == 201
    assert response.json()["shift_id"] == shift["id"]
    assert response.json()["minimum_roles"] == {"Barista": 1}
    assert response.json()["minimum_skills"] == {"pos": 1}
    duplicate = client.post(
        "/api/v1/requirements",
        json={"shift_id": shift["id"], "min_employees": 2},
    )
    assert duplicate.status_code == 409


def test_inactive_templates_cannot_be_used_as_employee_preferences_or_shift_source(client):
    template = client.post(
        "/api/v1/shift-templates",
        json={"name": "Morning", "start_time": "07:00", "end_time": "15:00"},
    ).json()
    deactivated = client.delete(f"/api/v1/shift-templates/{template['id']}")
    assert deactivated.status_code == 200
    assert deactivated.json()["active"] is False

    employee = client.post(
        "/api/v1/employees",
        json={
            "name": "Aisha",
            "role": "Barista",
            "hourly_pay": 150,
            "availability": [
                {
                    "day_of_week": 0,
                    "start_time": "07:00",
                    "end_time": "15:00",
                    "preferred_shift_ids": [template["id"]],
                }
            ],
        },
    )
    shift = client.post(
        "/api/v1/shifts",
        json={
            "template_id": template["id"],
            "name": "Morning",
            "shift_date": "2026-10-05",
            "start_time": "07:00",
            "end_time": "15:00",
        },
    )
    assert employee.status_code == 422
    assert shift.status_code == 422


def test_task_requires_existing_employee_and_can_be_managed(client):
    missing_owner = client.post(
        "/api/v1/tasks",
        json={
            "title": "Inventory count",
            "task_date": "2026-10-05",
            "start_time": "10:00",
            "end_time": "11:00",
            "employee_id": "missing",
        },
    )
    assert missing_owner.status_code == 422

    employee = client.post(
        "/api/v1/employees",
        json={"name": "Meera", "role": "Manager", "hourly_pay": 200},
    ).json()
    created = client.post(
        "/api/v1/tasks",
        json={
            "title": "Inventory count",
            "task_date": "2026-10-05",
            "start_time": "10:00",
            "end_time": "11:00",
            "employee_id": employee["id"],
            "criticality": "high",
            "priority": 2,
            "replacement_allowed": False,
        },
    )
    assert created.status_code == 201
    task = created.json()
    assert task["criticality"] == "high"
    assert task["replacement_allowed"] is False
    assert client.patch(f"/api/v1/tasks/{task['id']}", json={"priority": 1}).json()["priority"] == 1
    assert client.delete(f"/api/v1/tasks/{task['id']}").status_code == 204


def test_scheduling_rules_load_defaults_and_persist_updates(client):
    defaults = client.get("/api/v1/rules")
    assert defaults.status_code == 200
    assert defaults.json()["minimum_rest_hours"] == 12
    assert defaults.json()["weights"]["labor_cost"] == 1

    rules = defaults.json()
    rules["minimum_rest_hours"] = 10
    rules["weights"]["preference"] = 0.25
    saved = client.put("/api/v1/rules", json=rules)
    assert saved.status_code == 200
    assert saved.json()["minimum_rest_hours"] == 10
    assert saved.json()["weights"]["preference"] == 0.25


def test_relationships_and_field_validation_return_422(client):
    missing_shift_template = client.post(
        "/api/v1/shifts",
        json={
            "template_id": "missing",
            "name": "Evening",
            "shift_date": "2026-10-05",
            "start_time": "15:00",
            "end_time": "23:00",
        },
    )
    invalid_availability = client.post(
        "/api/v1/employees",
        json={
            "name": "Aisha",
            "role": "Barista",
            "hourly_pay": 150,
            "availability": [
                {"day_of_week": 7, "start_time": "15:00", "end_time": "12:00"}
            ],
        },
    )
    assert missing_shift_template.status_code == 422
    assert invalid_availability.status_code == 422
    assert client.get("/api/v1/employees/not-found").status_code == 404
