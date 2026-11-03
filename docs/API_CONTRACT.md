# API Contract

This documents the intended API direction.

**Historical legacy-backend endpoints (not the active product API; see v2 below):**
- `GET /health`
- `GET /api/v1/employees`
- `POST /api/v1/employees`
- `GET /api/v1/employees/{employee_id}`
- `POST /api/v1/optimize` — solve a scheduling problem with PuLP/CBC.
  Request: `{ employees[], shifts[], requirements[], weights? }`
  (weights default: labor_cost 1.0, extra_hours 10.0, preference 0.0,
  balance 0.5). Response: `{ status, assignments[], metrics,
  violations[], objective_breakdown, solver, explanation[] }`.
  `status` is `optimal` (HTTP 200), `infeasible` (HTTP 200 with reasons in
  `violations`), or invalid input (HTTP 400). See `HANDOFF.md` and
  `docs/examples/optimize-request.json`.
  An `optimal` result is additionally stored as the current schedule
  (infeasible/error outcomes never overwrite it).
- `GET /api/v1/schedule` — read the authoritative current schedule.
  Response (HTTP 200): `{ has_schedule, schedule }`. When nothing was built
  yet: `{ "has_schedule": false, "schedule": null }` (not an error).
  Otherwise `schedule` carries `{ id, generated_at, status, assignments[],
  shifts[], employees[], requirements[], metrics, objective_breakdown,
  explanation[], solver }` verbatim from the stored optimization result.

**Legacy-backend status only (historical; the v2 implementation is documented below):**
- `POST /api/v1/leave`
- `POST /api/v1/leave/{id}/approve`
- `POST /api/v1/leave/{id}/reject`
- `POST /api/v1/reoptimize`

## Clean-slate backend v2

The new implementation is isolated in `backend_v2/`; the legacy endpoints above
describe the original backend only. B01 through B06 currently implement:

- `GET /health` — liveness response with service/version.
- `GET /api/v1/workspace` — persisted workspace profile.
- `PATCH /api/v1/workspace` — partial profile update (`name`, `location`,
  `timezone`, `currency`); validation failures return HTTP 422.
- `GET|POST /api/v1/employees`, `GET|PATCH|DELETE /api/v1/employees/{id}` —
  create/read/update employees; DELETE deactivates rather than erasing history.
- `GET|POST /api/v1/shift-templates`, `GET|PATCH|DELETE /api/v1/shift-templates/{id}` —
  reusable patterns; DELETE deactivates the template.
- `GET|POST /api/v1/shifts`, `GET|PATCH|DELETE /api/v1/shifts/{id}` — dated
  shift demand. Creating from a template copies its role/staffing defaults.
- `GET|POST /api/v1/requirements`, `GET|PATCH|DELETE /api/v1/requirements/{id}` —
  one staffing requirement per dated shift. Requirements created from templates
  are created with the dated shift; standalone shifts can receive one separately.
  Payloads include total `min_employees`, `required_skills` (skills required of
  every assigned worker), and `minimum_roles` / `minimum_skills` maps for
  per-role/per-skill headcount minima.
- `GET|POST /api/v1/tasks`, `GET|PATCH|DELETE /api/v1/tasks/{id}` — operational
  tasks and their owner/skill/criticality data.
- `GET|PUT /api/v1/rules` — persisted scheduling-rule profile and objective
  weights. The B03 optimizer consumes supported scheduling limits and weights.
- `POST /api/v1/optimize` — requires `{start_date, end_date}` (inclusive),
  reads employees/shifts/requirements/rules from the workspace database, and
  records each outcome plus its exact input snapshot. The response includes a
  `run_id` for every attempt. It never accepts a client-owned roster. Only a
  validated optimal result becomes current; infeasible/error results preserve
  the last valid schedule.
- `GET /api/v1/schedule` — returns `{has_schedule, schedule, is_stale}`. The
  persisted schedule includes assignment data, captured domain inputs/rules,
  metrics, solver metadata, generation time, and input hash. It survives app
  restarts; `is_stale` becomes true when relevant workspace inputs change.
- `GET /api/v1/schedule/published` — reads the immutable employee-facing
  publication snapshot, or returns `{has_published: false, publication: null}`.
- `GET /api/v1/schedule/versions` and `GET
  /api/v1/schedule/versions/{version}` — read publication history and a
  historical immutable snapshot.
- `GET /api/v1/schedule/diff` — compares the current generated draft with the
  current published version. It returns assignment changes, metric deltas,
  explanations, and task-impact findings from the captured schedule snapshots.
- `GET /api/v1/schedule/versions/{version}/diff?against_version={version}` —
  compares two immutable published versions. When `against_version` is omitted,
  the immediately preceding version is used; version 1 compares against an
  empty initial publication.
- `POST /api/v1/schedule/publish` — publishes only the current, fresh,
  optimal generated schedule. Publishing is idempotent for the same schedule,
  increments the workspace version, and records `schedule.published` activity.
  New generated schedules remain drafts until explicitly published.
- `GET /api/v1/schedule/published/export` — downloads the current published
  snapshot as a workspace-scoped CSV attachment. It returns HTTP 409 when no
  schedule has been published and uses `Cache-Control: no-store`.

Schedule diffs are backend-owned. They do not generate assignments or move
tasks. A task impact identifies affected employee-day work, time overlap, or a
task left with an employee removed from a shift; `requires_review` tells the
manager whether explicit review is needed before publishing.

Scheduling Co-pilot intake adds:

- `POST /api/v1/copilot/interpret` — interprets a manager's natural-language
  request into a supported temporary rule proposal. It never writes data. It
  returns `ready`, `needs_clarification`, or `unsupported` and always includes
  the proposed date scope when one is understood.
- `GET /api/v1/copilot/directives` — lists active temporary rules.
- `POST /api/v1/copilot/directives` — confirms and persists one reviewed
  temporary rule. The rule is audited and does not change the permanent Rules
  profile.
- `DELETE /api/v1/copilot/directives/{id}` — revokes an active temporary rule.

The first supported directives are overtime permission, maximum daily hours,
minimum rest hours, and maximum shifts per day. A directive applies to schedule
windows fully contained by its date range; the generated schedule snapshot
records the active directives and effective rules for auditability.

Employee import adds:

- `POST /api/v1/copilot/employees/import/preview` — parses pasted CSV/TSV
  workforce data without writing it. It returns normalized rows, detected
  columns, row-level errors, warnings, and parsed availability windows.
- `POST /api/v1/copilot/employees/import/confirm` — creates only the reviewed
  rows supplied by the manager. The request runs in the normal transaction and
  emits one audited import event; a failed row rolls back the whole import.

The first import format supports `name`, `role`, and `hourly_pay`, with optional
`max_weekly_hours`, `skills`, `availability`, and `status`. Availability uses
entries such as `Mon 09:00-17:00; Tue 09:00-17:00`. No image/OCR claim is made
by this contract yet.
- `POST /api/v1/comparison` builds a deterministic first-fit baseline from the
  current schedule's captured input snapshot and returns signed deltas.
- `GET /api/v1/comparison` returns a comparison only while its optimized
  schedule ID matches the current, non-stale schedule.
- `GET /api/v1/demo` serves the immutable seven-person sample fixture.
- `POST /api/v1/demo/run` runs the baseline and real optimizer on the same
  fixture snapshot; `GET /api/v1/demo/comparison` reads its saved result.
- `POST /api/v1/demo/reset` removes demo comparison state only.
- `GET|POST /api/v1/leave` lists and creates workspace leave requests. New
  requests are pending; creation validates the employee reference and records
  `submitted_by` from the authenticated owner/manager actor. The response keeps
  `employee_id` as the affected employee and does not accept a client-supplied
  submitter identity.
- `GET /api/v1/leave/{id}` reads one request; `GET
  /api/v1/leave/{id}/impact` reports intersecting scheduled shifts/tasks,
  qualified replacements, and risk.
- `POST /api/v1/leave/{id}/approve` and `/reject` permit one terminal decision
  from pending status. Approved leave becomes a hard optimizer constraint.
- `POST /api/v1/reoptimize` solves the current schedule period using the
  latest approved leave and returns assignment/metric differences. A failed
  solve does not overwrite the previous valid schedule.

Workspace and domain records are stored in SQLite. The default database file is
`backend_v2/data/optishift.sqlite3` when launched from `backend_v2/`; configure
`OPTISHIFT_DATABASE_PATH` to use another path. The v2 optimizer is callable as
`app.optimizer.optimize` and accepts the B02 domain inputs/rules. It returns
optimal/infeasible/error, diagnostics, metrics, a weighted objective breakdown,
and explanations, validating every optimal result independently. B05 demo and
comparison APIs and B06 leave/re-optimization APIs are implemented. Interactive
frontend integration is underway by product area: Overview, Schedule, Demo
Mode, Time Off, Rules, Team, Settings, and Tasks now use the v2 path for their
implemented workflows. Schedule includes reusable shift templates, template-
backed and custom dated shifts, staffing requirement editing, demand
maintenance after schedule generation, grid/calendar/coverage presentation,
publication, and published CSV export. The Forest & Sage redesign uses these
same contracts; it does not add a frontend schedule solver or copy static demo
metrics. Notifications remain deferred. The SQLite build/test identity and
privacy foundation adds:

- `POST /api/v1/auth/bootstrap`, `POST /api/v1/auth/login`, `POST
  /api/v1/auth/logout`, and `GET /api/v1/auth/me` for local accounts and
  bearer sessions.
- `POST /api/v1/auth/invitations/{token}/accept` for single-use invitations.
- `GET /api/v1/auth/workspaces` returns active memberships with safe workspace
  display metadata for the authenticated workspace selector.
- `POST /api/v1/auth/workspaces` creates an isolated workspace for the
  authenticated caller, returns the new workspace and owner membership, and
  initializes default rules, retention, and audit state transactionally.
- `GET /api/v1/workspace/members`, `POST /api/v1/workspace/invitations`, and
  owner-only membership role/revocation routes.
- `GET /api/v1/activity?limit=...` returns owner/manager workspace audit events
  (`id`, `workspace_id`, `actor_id`, `actor_type`, `action`, `request_id`,
  `resource_type`, `resource_id`, `metadata`, `occurred_at`). Overview requests
  six recent events; activity failure is independent of publication/leave data.
- `GET /api/v1/privacy/export` for owner-only versioned workspace export with
  `Cache-Control: no-store`; demo data is excluded.
- `POST /api/v1/privacy/employees/{id}/anonymize` for idempotent employee
  anonymization including serialized schedule-history scrubbing.
- `GET|PUT /api/v1/retention` and `POST /api/v1/retention/purge` for owner-managed
  retention policy, dry-run, and bounded purge.

Set `OPTISHIFT_AUTH_REQUIRED=true` for strict API authentication and
`VITE_AUTH_REQUIRED=true` for the frontend bootstrap/login flow. Production
identity, managed database, migrations, backups, and restore verification remain
final hardening/deployment work. When a user has more than one active
membership, requests may select a membership with the validated
`X-OptiShift-Workspace` header; the server rejects workspace IDs for which the
session has no active membership.

`GET /api/v1/auth/workspaces` intentionally discovers memberships without
requiring the client-selected workspace header. Its response shape is:

```json
[
  {
    "membership": {
      "id": "membership_…",
      "workspace_id": "workspace_…",
      "user_id": "user_…",
      "role": "owner",
      "status": "active",
      "created_at": "2026-10-17T00:00:00+00:00",
      "updated_at": "2026-10-17T00:00:00+00:00"
    },
    "workspace": {
      "id": "workspace_…",
      "name": "North Clinic",
      "location": "Pune",
      "timezone": "Asia/Kolkata",
      "currency": "INR",
      "created_at": "2026-10-17T00:00:00+00:00",
      "updated_at": "2026-10-17T00:00:00+00:00"
    }
  }
]
```

The active frontend renders this response in the authenticated workspace
selector. Selecting a membership persists its workspace ID, revalidates the
current member, and remounts workspace-scoped pages before sending subsequent
requests with the selected header. The selector also posts a strict create
payload and automatically selects the returned workspace.

Workspace creation accepts `name` plus optional `location`, `timezone`, and
three-letter `currency`. The authenticated caller receives an active owner
membership. No employees, shifts, tasks, leave, schedules, or demo records are
copied from the current workspace. A failed initialization rolls back the
workspace, membership, defaults, and audit event together.

Employee self-service adds:

- `POST|DELETE /api/v1/employees/{employee_id}/link` — owner/manager account
  linking and unlinking. The target must be an active employee-role member of
  the same workspace.
- `GET /api/v1/me/employee` — the authenticated employee's linked profile.
- `PATCH /api/v1/me/employee/availability` — updates only the linked
  employee's availability.
- `GET /api/v1/me/schedule` — returns only the linked employee's assignments
  and referenced shifts from the current published snapshot, including
  `publication_version` and `published_at`; unpublished generated drafts are not
  exposed. EmployeePortal shows these publication details when present.
- `GET|POST /api/v1/me/leave` — reads and creates leave for the linked
  employee; the employee ID and `submitted_by` actor are derived from the
  authenticated account.

Employee-role accounts remain blocked from manager-facing team, rules,
optimizer, and full leave routes. The frontend renders `EmployeePortal` for an
authenticated employee when `VITE_AUTH_REQUIRED=true`.
