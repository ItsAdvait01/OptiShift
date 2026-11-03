# Architecture

This document reflects the current product architecture. `backend_v2/` is the
canonical backend; the legacy `backend/` path is not part of the product flow.

- **Frontend**: React 19 + TypeScript + Vite + Tailwind (`frontend/src/`).
  The user-approved Forest & Sage shell follows
  `ui/optishift_redesign_demo.html` in light and dark modes, preserving older
  Stitch assets. `AppShell` provides grouped navigation and workspace controls;
  routes are `/`, `/schedule`, `/demo`, `/team`, `/time-off`, `/tasks`, `/rules`,
  `/settings`. Single API client (`api.ts` via `VITE_API_URL`); pages: Overview
  (backend metrics/comparison/stale state, publication, coverage pulse, and live
  activity), Schedule (authoritative grid/calendar/coverage, shift inspector,
  demand/templates, publication and CSV), Team (live employee CRUD and
  availability), TimeOff (leave impact/approval/re-optimization), Tasks
  (operational task CRUD), Rules (persisted backend rule profile), Settings
  (persisted workspace profile).
  Both Overview and Schedule read the ONE backend current schedule through
  `useCurrentSchedule`; no frontend-owned schedule state, no optimizer logic
  in the frontend (grep-verified); no store libraries (React state + fetch
  only).
- **Backend**: The canonical FastAPI application is `backend_v2/app/main.py`,
  serving `/health`, workspace/domain routes, schedule lifecycle, demo,
  comparison, leave, and re-optimization APIs:
```text
API (backend_v2/app/api/, thin)
  ↓
Services (backend_v2/app/services/)
  ↓
Optimization Engine (backend_v2/app/optimizer/: model, engine, eligibility, validation)
 ↓
PuLP 2.8.0 + CBC (PULP_CBC_CMD)
```
  Decision variables: binary x[e,s] for eligible (employee, shift) pairs.
  Hard constraints include availability, one shift/day, maximum hours,
  minimum staffing, skills/role, active status, approved leave, and rest;
  ineligible employee/shift pairs are removed structurally. The weighted
  objective is configured by persisted workspace rules.
  Post-solve validation independently re-checks every hard constraint.
- **Current schedule (B04)**: `backend_v2/app/services/schedule_service.py`
  owns the persisted authoritative schedule lifecycle. SQLite stores valid
  schedules and input snapshots across restarts; relevant workspace changes
  mark the saved schedule stale, and invalid/infeasible outcomes do not replace
  the last valid result.
- **Schedule change review**: `ScheduleService` compares immutable published
  snapshots with a current generated draft or another published version. The
  diff includes assignment changes, metric deltas, explanations, and task
  impacts from the snapshots' captured task state. It reports conflicts for
  manager review; it does not silently reassign tasks or publish schedules.
- **Scheduling Co-pilot intake**: `CopilotService` converts a narrow,
  transparent natural-language request into a reviewable temporary directive.
  Interpretation is separate from confirmation; only confirmed directives are
  persisted and applied by `ScheduleService`. It is an input boundary, not a
  second optimizer or an authority that can publish schedules.
- **Workforce import**: The same Co-pilot boundary previews normalized CSV/TSV
  employee rows and availability windows before confirmation. Confirmed rows
  use the existing `DomainService` and request transaction; import parsing never
  writes directly to persistence.
  Infeasible/error outcomes never overwrite a valid stored schedule.
- **Data/Storage**: SQLite repositories in `backend_v2/app/data/`. The legacy
  in-memory backend is not part of the product path.
- **Communication**: Frontend calls REST API over HTTP.

The theme is presentation-only: CSS RGB-channel semantic variables and Tailwind
aliases resolve both palettes, `useTheme` persists `optishift.theme`, and the HTML
entry initializes `data-theme` before paint. Login and EmployeePortal share the
same theme without adding manager routes to employee access.

`useOperations` loads workspace leave, audit activity, and publication metadata
independently with separate error states. Successful API mutations emit a local
`optishift:data-changed` event, refreshing supporting data and workspace headers;
window focus also refreshes operations data. It does not generate assignments,
infer replacement eligibility, or replace the backend-owned schedule lifecycle.
The Time Off badge counts returned pending requests; notifications remain
disabled until a delivery contract exists.

We are intentionally keeping the architecture small and avoid microservices, Kafka, Redis, or heavy cloud infrastructure.

## Clean-slate backend rebuild

The separate `backend_v2/` package is the new backend implementation. It is
being built from scratch and does not import from legacy `backend/`. B01-B06
are complete. B05 adds a deterministic baseline/comparison service and a
fixed seven-person demo fixture with isolated persisted comparison state and
demo-only reset. Workspace comparisons are linked to the current schedule ID
and hidden when stale or superseded. B06 adds persisted leave requests, impact
analysis, and approved-leave optimizer constraints with re-optimization diffs.
B07 is broader UI contract integration. B01/B02 provide a FastAPI app factory,
environment-backed configuration, SQLite
repositories, typed workspace and domain models, thin API routes, and services.
Current v2 domains include workspace, employees/availability, shift templates,
dated shifts/staffing requirements, tasks, scheduling rules, and leave requests
with an authenticated `submitted_by` actor snapshot. Later
backend-specific phases and their acceptance gates are tracked in
`docs/BACKEND_IMPLEMENTATION_REPORT.md`; the original P01–P10 roadmap remains
the product roadmap.

B03 adds the independent `backend_v2/app/optimizer/` MILP engine and validator.
It enforces active/role/skill/availability eligibility, exact minimum staffing
targets and per-role/per-skill minimum headcounts (no maximum staffing value
exists in the current model), daily shift and duration limits, weekly
limits/overtime, and minimum rest. Its objective
weights labor cost, overtime, weekday-matched template preferences, and
absolute deviation from equal shares of required workload. Weekend rotation and
pattern stability lack historical inputs and are not claimed as enforced.
`ScheduleService` and `ScheduleRepository` persist every run/input snapshot and
the current valid schedule. The current schedule endpoint exposes an input-stale
flag; an infeasible or failed solve cannot replace the last valid result.

The SQLite build/test foundation now also contains local identity and compliance
boundaries: `AuthRepository` stores users, workspace memberships, hashed bearer
sessions, and hashed invitation tokens; `core/auth.py` resolves a typed request
context; workspace repositories read the request-scoped workspace ID through a
ContextVar; and `ComplianceRepository` stores append-only audit events,
retention policies, exports, and anonymization operations. Production identity,
managed PostgreSQL, schema migrations, backups, and restore verification remain
final hardening/deployment work.

`GET /api/v1/auth/workspaces` exposes only the authenticated user's active
memberships with workspace profile metadata. The strict frontend uses that
response for the shell workspace selector, persists the selected workspace ID,
and remounts the authenticated shell after a switch. Discovery omits the
client-selected workspace header so a stale browser value cannot invalidate a
new user's valid session; subsequent workspace-scoped requests still send the
validated `X-OptiShift-Workspace` header.

`POST /api/v1/auth/workspaces` uses the workspace repository's atomic
provisioning path to create a new isolated workspace, owner membership,
scheduling rules, retention policy, and audit event. The frontend selector
submits the profile form and selects the returned workspace through the same
authenticated switch path.

Schedule generation and schedule publication are deliberately separate. The
latest valid generated schedule remains the manager-facing draft/current
candidate, while `schedule_versions` stores immutable employee-facing
publication snapshots and `current_published_schedules` points to the active
version. Employees read the published snapshot through self-service; a new
generated or stale schedule does not silently replace what employees see.

Employee accounts are optionally linked to employee domain records in the
workspace. The self-service router derives the employee ID from the
authenticated membership link and returns only own-record profile,
availability, schedule, and leave data; it never accepts a client-owned
employee ID for those operations.
