"""Immutable UrbanBrew sample data; never seeded into the user workspace."""

from datetime import date, time, timedelta

from app.models.comparison import DemoDataset
from app.models.domain import DatedShift, Employee, SchedulingRules, StaffingRequirement
from app.models.schedule import ScheduleInputSnapshot


DEMO_ID = "urbanbrew-cafe-v1"
DEMO_START = date(2026, 9, 28)
DEMO_END = DEMO_START + timedelta(days=6)


def get_demo_dataset() -> DemoDataset:
    staff = [
        ("Rahul V.", "Barista", ["barista", "espresso", "cashier"], 180),
        ("Aisha K.", "Barista", ["barista", "espresso", "cashier"], 150),
        ("Vikram M.", "Kitchen Prep", ["kitchen", "prep", "cashier"], 145),
        ("Kavita N.", "Shift Supervisor", ["supervisor", "cashier", "barista"], 175),
        ("Arjun P.", "Barista", ["barista", "espresso"], 140),
        ("Sneha R.", "Cashier", ["cashier", "pos"], 135),
        ("David L.", "Counter Service", ["cashier", "floor"], 130),
    ]
    employees = [
        Employee(
            id=f"demo-employee-{index}", name=name, role=role, skills=skills,
            hourly_pay=pay, max_weekly_hours=32,
        )
        for index, (name, role, skills, pay) in enumerate(staff, start=1)
    ]
    templates = [
        ("morning", "Morning", time(7), time(11), {"barista": 1, "cashier": 1}),
        ("afternoon", "Afternoon", time(12), time(16), {"kitchen": 1, "cashier": 1}),
        ("evening", "Evening", time(17), time(21), {"barista": 1, "cashier": 1}),
    ]
    shifts: list[DatedShift] = []
    requirements: list[StaffingRequirement] = []
    for day_index in range(7):
        shift_date = DEMO_START + timedelta(days=day_index)
        for template_id, label, start, end, skills in templates:
            shift_id = f"{template_id}-{shift_date.isoformat()}"
            shifts.append(DatedShift(
                id=shift_id, template_id=template_id, name=label, shift_date=shift_date,
                start_time=start, end_time=end,
            ))
            requirements.append(StaffingRequirement(
                id=f"requirement-{shift_id}", shift_id=shift_id, min_employees=2,
                minimum_skills=skills,
                minimum_roles={"Shift Supervisor": 1} if template_id == "evening" else {},
            ))
    return DemoDataset(
        business={"id": DEMO_ID, "name": "UrbanBrew Café", "location": "Mumbai"},
        description="A fixed seven-day sample scenario for comparing a manual baseline with the optimizer.",
        horizon_days=7, week_start=DEMO_START, week_end=DEMO_END, currency="INR",
        currency_symbol="₹", employees=employees, shifts=shifts, requirements=requirements,
    )


def demo_snapshot() -> ScheduleInputSnapshot:
    data = get_demo_dataset()
    return ScheduleInputSnapshot(
        workspace_id=DEMO_ID, start_date=DEMO_START, end_date=DEMO_END,
        employees=data.employees, shifts=data.shifts, requirements=data.requirements,
        rules=SchedulingRules(),
    )
