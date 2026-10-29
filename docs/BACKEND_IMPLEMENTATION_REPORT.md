# OptiShift Backend Implementation Report

**Status:** Implementation plan and progress log. B01 through B06 are complete; B07 frontend cutover is in progress. `backend_v2/` is the canonical product backend; the legacy `backend/` is out of product scope.

**Purpose:** Define a clean-slate backend implementation that supports the current OptiShift UI and re-implements the product capabilities present or partially present in the existing backend. Existing backend internals are reference material only; the new backend will have its own models, services, optimizer integration, persistence, API, and tests.

## 1. Executive summary

The new backend is a greenfield implementation. The current backend will be inspected as a source of requirements and parity cases, but its code, data store, routes, services, and optimizer modules will not be reused as implementation dependencies. The new backend must independently provide the current UI contract and re-implement the existing product capabilities: employee and shift management, schedule optimization, authoritative schedule storage, baseline comparisons, demo mode, leave requests and impact analysis, approval/rejection, and re-optimization.

The seven-person daily roster and its savings, coverage, activity, and chart values are presentation/demo content. They must not be interpreted as current customer data or used as hardcoded optimization output. Demo mode will have an explicitly separate dataset and state. The normal workspace will read its own team, shift requirements, schedule, rules, and leave requests through the API.

Recommended first delivery: define the new backend boundary, data model, storage, and API contract, then implement the clean backend end-to-end against that contract. The new optimizer path must be independently implemented and verified against the business constraints; parity with current behavior is a requirement, not a reason to import the existing solver modules. The seven-person UI roster and its displayed figures remain demo-only fixtures and must never be used as normal workspace state.

## 2. What the current UI requires

The app shell exposes Overview, Schedule, Demo Mode, My Team, Time Off, Rules, and Settings. Their backend needs are:

| UI area | Backend responsibility | Current observations |
|---|---|---|
| Overview | Workspace team count, authoritative schedule metrics, comparison/savings when available, recent activity | Active `Overview.tsx` reads workspace employees, the authoritative v2 schedule, comparison state, and now shows stale-schedule warnings. |
| Schedule | Read the authoritative schedule; configure dated demand; submit optimization inputs; show empty, loading, infeasible, stale, and error states | Active `Schedule.tsx` uses the v2 schedule lifecycle. `ScheduleDemandSetup` can create dated shifts and staffing requirements in an empty workspace; template/edit UI remains follow-up work. |
| Demo Mode | Read demo fixture; run baseline and optimizer; return actual comparison; reset only demo state | `DemoMode.tsx` and client methods use the isolated v2 demo APIs. Demo data remains separate from normal workspace records. |
| My Team | List, create, update, deactivate, and validate real workspace employees | Active `Team.tsx` uses v2 employee CRUD, preserves availability windows, and labels soft deactivation without erasing history. |
| Time Off | List and submit leave; inspect impact; approve/reject; re-optimize when needed | Active `TimeOff.tsx` uses the v2 leave, impact, decision, and re-optimization endpoints. |
| Rules | Read and update scheduling limits and objective weights | Active `Rules.tsx` reads and saves the persisted v2 rule profile and warns when schedule inputs become stale. |
| Settings | Read/update supported workspace profile fields | Active `Settings.tsx` uses the v2 workspace endpoint for name, location, timezone, and currency. Unsupported notifications, account, and reset controls are not presented as live behavior. |

## 3. Existing backend capability inventory (parity requirements)

The current repository contains two partially overlapping backend paths. They will not be reused, but their intended and existing behavior must be accounted for in the replacement:

1. The original domain includes employee and availability models, shift/task models, leave status and impact, an in-memory store, a greedy baseline, a MILP optimizer, metrics, and re-optimization/diff behavior. The store seeds eight UrbanBrew staff, three shift templates, tasks, and leave data on startup.
2. The newer optimizer path has typed dated shifts, staffing requirements, objective weights, optimization outcomes, independent validation, and a current-schedule service designed for the frontend's types.

The route wiring currently does not consistently expose the newer optimization routes: `main.py` includes employee, shift, task, schedule, leave, demo, and comparison routers, while `api/optimize.py` exists separately and is not included there. The older `api/schedule.py` also owns `/schedule` and `/optimize`, maps data into the newer frontend shape using placeholder/approximate metrics, and conflicts in responsibility with the newer optimizer/service path. Employee route mapping drops availability windows and forces status to active. `api/demo.py` and `api/comparison.py` are stubs. These are known defects and contract lessons for the replacement, not code to port. The existing backend's demo data is also distinct from the seven-person Overview presentation fixture.

The replacement must have one API route per operation, one authoritative service/store path, and one canonical model family. It must not preserve approximate metrics or hardcoded user-facing “success” values. Existing API behavior will be recorded as parity cases where it reflects a valid product capability; implementation details and faulty contracts will not be copied.

### Required capability parity

The clean implementation must cover these existing backend capabilities, with correct behavior and tests:

- Employee, availability, skill, pay, weekly-hour-cap, active-status, shift, staffing-requirement, task, and leave data handling.
- MILP schedule generation with hard checks for availability, approved leave, one shift per employee per day, weekly maximum hours, required staffing, and required skills/roles; retain an independent post-solve validator.
- Cost, hours, overtime, coverage, and fairness metrics, with a deterministic manual baseline and signed baseline-to-optimized deltas.
- Leave impact analysis including affected tasks/shifts, risk explanation, and qualified replacement candidates; approve/reject transitions and before/after schedule diff after re-optimization.
- Current schedule behavior that keeps the last valid schedule when a solve is infeasible or fails.
- A fixed demo scenario that exercises these capabilities without sharing normal-workspace state.

Preferences and soft-objective weights should be explicit, persisted inputs. Do not claim preferences are optimized unless employee preference data is captured and actually used by the new solver.

The current `CURRENT_STATE.md` says P05 is complete and P06 is next, but live code has P06 client/page work mixed in and the backend demo endpoints are stubs. This request changes the intended scope to a clean-slate backend, including functionality previously assigned to earlier phases. Before coding, update the phase/scope in `CURRENT_STATE.md` and roadmap notes explicitly; do not describe the broad rebuild as P06-only.

## 4. Target architecture

Build a fresh, small modular monolith. Recommended stack: Python, FastAPI, Pydantic, and PuLP/CBC, selected for compatibility with the existing frontend contract and scheduling requirements. Dependency versions and startup behavior will be defined afresh. Do not import modules from the current `backend/app` package into the new app.

```text
React API client
      ↓ versioned REST routes (validation and HTTP mapping only)
Services (workspace, employee, schedule, comparison, demo, leave, rules)
      ↓
Repositories / data access (one source of truth per workspace)
      ↓
Optimizer modules (constraints, objective, solver, independent validator)
```

Routes stay thin. Business rules stay in services. Optimization mathematics and its independent post-solve validation stay in optimizer modules. The frontend renders API responses and owns no scheduling or comparison calculations.

For the first local/hackathon implementation, use SQLite so workspace edits, leave decisions, and the current schedule survive a backend restart without a separate database service. Use a newly designed schema and repository layer. Keep demo fixture data/state separate from workspace records, and make demo reset incapable of clearing the user's workspace. The storage implementation is new even where field concepts resemble existing models.

## 5. Data model plan

Define typed request/response models and stable IDs from the UI and product requirements. Treat existing models as a checklist only; define and implement a new canonical schema rather than importing or adapting the existing backend's model classes.

- **Workspace:** id, display name, location, timezone, currency, created/updated timestamps. For the current single-workspace UI, start with one local workspace context, but include workspace IDs at the data boundary so a future multi-store change does not require mixing demo and customer records.
- **Employee:** id, name, role, skills, hourly pay, maximum weekly hours, active/inactive status, availability windows by weekday and time, optional shift preferences. Availability submitted by the UI must round-trip unchanged.
- **Shift template / dated shift:** template name and time window; dated instances include date, role or skill requirements, minimum staffing, optional maximum staffing, and duration derived from start/end including overnight handling.
- **Scheduling rules:** weekly hour cap, minimum rest, max shifts/day, staffing minimums, and objective weights. Store and validate rule values; optimizer must receive them explicitly. Never advertise a setting as effective until the optimizer enforces it.
- **Leave request:** employee, date range, type, reason, status, manager note, timestamps. Approved leave feeds schedule feasibility; pending leave does not silently change assignments.
- **Schedule run/current schedule:** run ID, workspace, period, input version/snapshot, generated timestamp, solver/status, assignments, metrics, explanations/violations. Only a validated optimal result may replace the current schedule.
- **Comparison:** baseline and optimized snapshots derived from the same input snapshot, signed metric deltas, explanatory summary, generated timestamp. Savings are nullable until a valid comparison exists; negative savings remain negative.
- **Demo workspace:** fixed, versioned sample fixture and demo-only run/comparison state, isolated from normal workspace records.
- **Activity event:** append-only records for material actions such as employee changes, schedule generation, and leave decisions. Show only events produced by backend operations; do not recreate the static sample activity feed.

## 6. Proposed API contract

Keep `/api/v1` and align responses to `frontend/src/types.ts` after confirming field names. All list reads return arrays; absent singleton resources return an explicit envelope with `has_*: false` and `null`; validation errors return structured HTTP 422 details; not-found returns 404; optimizer infeasibility is a valid result with status and constraint explanations, not a transport-level success schedule.

| Method and endpoint | Purpose |
|---|---|
| `GET /health` | Backend liveness and version; do not use it as proof that all workspace data is ready. |
| `GET /api/v1/workspace` / `PATCH /api/v1/workspace` | Read/update business name, location, timezone, and currency used by the UI. |
| `GET /api/v1/dashboard` | One consistent overview payload: workspace summary, active employee count, current schedule reference/metrics, current comparison if it matches that schedule, and recent backend activity. Empty/unavailable metrics remain null. |
| `GET /api/v1/employees` / `POST /api/v1/employees` / `GET|PATCH /api/v1/employees/{id}` | Employee CRUD and status updates with full availability preservation. |
| `GET /api/v1/shifts` / `POST /api/v1/shifts` / `PATCH /api/v1/shifts/{id}` | Read and manage shift templates/dated demand. |
| `GET /api/v1/rules` / `PUT /api/v1/rules` | Read and update validated scheduling rules and staffing requirements. |
| `POST /api/v1/optimize` | Generate a schedule from server-owned workspace employees, rules, and dated shift demand. Request supplies period and optional scenario overrides; it does not supply a competing employee database. |
| `GET /api/v1/schedule` | Current authoritative schedule envelope; includes the exact employees, shifts, requirements, metrics, and solver metadata used for that result. |
| `POST /api/v1/comparison` / `GET /api/v1/comparison` | Explicitly generate/read a baseline comparison for the current schedule/input snapshot. A stale comparison is not shown as current. |
| `GET /api/v1/leave` / `POST /api/v1/leave` / `GET /api/v1/leave/{id}/impact` / `POST /api/v1/leave/{id}/approve` / `POST /api/v1/leave/{id}/reject` | New leave lifecycle and impact-analysis implementation, covering affected shifts/tasks and qualified replacements. |
| `POST /api/v1/reoptimize` | Re-run after approval and return a before/after diff; only replace current schedule after a valid result. |
| `GET /api/v1/demo` / `POST /api/v1/demo/run` / `GET /api/v1/demo/comparison` / `POST /api/v1/demo/reset` | Serve/run/reset only the versioned demo fixture and isolated comparison state. |
| `GET /api/v1/activity` | Read recent real workspace events for Overview. |

The exact endpoint set can be delivered in roadmap increments. Do not implement later-phase functionality just because it appears in the full target contract.

## 7. Core operation flows

### Normal schedule generation

1. UI requests employees, rules, shift demand, and current schedule from the normal workspace APIs.
2. Manager chooses the schedule period and invokes `POST /optimize`.
3. Service snapshots a consistent input set, validates it, and invokes the newly implemented MILP engine.
4. Optimizer enforces hard constraints and produces its result; independent validator checks every assignment.
5. On validated optimal: save run/current schedule and mark previous comparison stale. On infeasible/error: return reasons and preserve the last valid schedule.
6. Overview and Schedule read the same current schedule ID and metrics.

### Demo comparison

1. UI requests the clearly labeled sample dataset from `/demo`.
2. Manager explicitly runs the demo.
3. Backend calculates a deterministic manual baseline and solves the same demo input using the optimizer.
4. Backend calculates signed deltas and saves only to demo state.
5. Reset clears only demo run/comparison state and restores the demo fixture; it never resets workspace employees or schedules.

### Leave approval

1. Submit leave as pending and return the request ID.
2. Compute impact from affected shifts/tasks and qualified replacement candidates.
3. Approve/reject with valid state transition and audit event.
4. On approval, explicit re-optimization incorporates approved leave. Preserve the prior schedule if the new solve is infeasible.

## 8. Backend rebuild phases

These are backend-specific delivery phases for the clean-slate rebuild; they do not replace the repository's P01–P10 roadmap. Only the phase explicitly started should be implemented at a time.

| Phase | Scope | Completion gate |
|---|---|---|
| **B01 — Greenfield foundation (complete)** | Create a new `backend_v2/` package with its own dependency manifest, settings, FastAPI app factory, versioned router, SQLite connection/schema/repository foundation, typed Workspace model, `GET /health`, `GET/PATCH /api/v1/workspace`, CORS configuration for local frontend origins, startup instructions, and isolated tests. Leave the existing `backend/` directory untouched. | Clean start from the new package; health and workspace endpoints work; workspace updates persist across app restarts; tests use temporary SQLite files; no imports from the old backend package. |
| **B02 — Workspace domain data (complete)** | Add new employee, availability, shift-template, dated-shift, staffing-requirement, task, and scheduling-rule models; workspace-scoped SQLite repositories and CRUD routes. | Typed payloads round-trip without dropping availability, skills, status, pay, shift demand, or rule values; invalid references and invalid values are rejected. |
| **B03 — New optimization engine (complete)** | Independently implement a PuLP/CBC MILP engine, workspace-rule constraints, weighted objective, solver diagnostics, metrics, and independent post-solve validation. This is a pure optimizer module; schedule persistence and API lifecycle remain B04. | Feasible/infeasible cases, configured hard constraints, overnight duration, and objective behavior are covered; no imports from the legacy backend. |
| **B04 — Schedule lifecycle (complete)** | Add schedule-run persistence, current schedule, generation service, input snapshots, and authoritative schedule API; preserve last valid schedule on failed/infeasible runs. | API reads the same persisted schedule and metadata; input changes mark it stale; invalid runs never replace it; restart retains the schedule. |
| **B05 — Baseline and demo (complete)** | Implement deterministic manual baseline, comparison calculations, versioned demo fixture, isolated demo run/comparison/reset APIs; serve the existing Demo Mode route/page contract. | Demo calculations come from backend logic; reset cannot affect normal workspace; deltas are signed and reproducible. |
| **B06 — Leave and re-optimization (complete)** | Implement leave requests/status transitions, affected task/shift analysis, replacement candidates, approve/reject actions, re-optimization, and before/after diff. | Leave impact is evidence-based; re-optimization consumes approved leave; failed solves preserve the prior valid schedule. |
| **B07 — UI contract integration** | Connect Overview, Schedule, Team, Time Off, Rules, and Settings to the new API; remove demo literals from normal workspace; show honest loading/empty/error/infeasible states. | Every active screen reflects API responses; disconnected backend cannot display sample metrics as live data. |
| **B08 — Hardening and cutover** | Full API/service/integration coverage, deployment configuration, CORS/logging/security review, documentation, Sentinel verification, then deliberate frontend API cutover. | All checks actually run are recorded; old backend remains available until parity and cutover criteria pass. |

### B01 implementation detail

B01 established the independent backend foundation and persisted workspace profile. It did not implement employee CRUD, scheduling, demo comparison, leave, optimizer logic, or frontend cutover; those belong to later phases. It established the package boundary and persisted workspace record that those features will use.

### B02 implementation detail

B02 adds workspace-scoped employee records (including round-trippable weekly availability and shift preferences), reusable shift templates, dated shifts, one staffing requirement per dated shift, operational task records, and persisted scheduling-rule inputs. Staffing requirements support a total minimum headcount, skills required of all assigned workers, and minimum headcounts by role/skill to match the Rules UI. Creating a dated shift from a template copies that template's role and staffing defaults into the shift and its requirement. Creating a standalone dated shift leaves its staffing requirement to a separate API call. Employee and template `DELETE` actions deactivate records; deleting a dated shift also removes its associated staffing requirement. Rule values are stored and validated in B02; supported scheduling constraints and objective weights are consumed by the B03 optimizer. Schedule generation through the API remains B04.

Each phase should update `CURRENT_STATE.md` and relevant API/architecture docs. Tests should cover the phase's service and HTTP contract. Across later phases, integration cases should include empty workspace, feasible and infeasible optimization, comparisons, leave impact, and demo isolation. Verification results must report only commands actually run.

### B03 implementation detail

The optimizer is isolated in `backend_v2/app/optimizer/` and accepts the typed B02 employees, dated shifts, staffing requirements, and saved rules. It selects exactly the configured total minimum number of qualified people per shift (the current domain model has no maximum staffing field), then enforces active status, any shift-wide required role/skills, minimum role and skill headcounts from the Rules UI, full same-day availability coverage, daily shift count/hours, weekly caps, and minimum rest including overnight intervals. When overtime is enabled, the solver may use up to four hours above the normal rules cap, bounded by each employee's own weekly maximum. B06 adds approved leave as another hard eligibility condition.

The weighted objective includes labor cost, overtime, stated template preferences (only on matching weekdays), and absolute deviation from equal shares of required workload. Weekend rotation and abrupt pattern avoidance are not enforced: there is no historical schedule input or persisted pattern rule to calculate them from yet. The legacy optimizer is not imported or called. The engine returns optimal/infeasible/error diagnostics, metrics, objective breakdown, and explanations. Every optimal solution is checked by a separate validator before it is returned. B03 does not expose `/optimize` or persist current schedules; those are B04 responsibilities.

### B04 implementation detail


### B05 implementation detail

`build_baseline` creates a deterministic chronological first-fit schedule from the same captured input snapshot as the optimized schedule. It does not optimize or revise earlier assignments; its assignments respect eligibility, availability, daily limits, weekly caps, and rest constraints. Metrics are calculated from those assignments. `ComparisonService` computes signed cost, hours, staffing-coverage percentage-point, overtime, and hours-spread deltas. Workspace comparisons require a current non-stale schedule, and reads only return a comparison whose optimized schedule ID still matches the current schedule.

The versioned `urbanbrew-cafe-v1` fixture is a fixed seven-day, seven-employee, 21-shift sample served by `GET /api/v1/demo`. `POST /api/v1/demo/run` runs the deterministic baseline and the real MILP optimizer against the same fixture snapshot. Comparison state is persisted in a demo namespace separate from workspace comparisons. `POST /api/v1/demo/reset` removes only demo comparison state; fixture data is immutable and never seeded into normal workspace records. The active Demo Mode page already uses these endpoint shapes, so no frontend route redesign was needed in B05. Broader Overview/Schedule/Team/Rules/Settings cutover remains B07.

### B06 implementation detail

Leave requests are workspace-scoped SQLite records with employee, inclusive date range, full-day/morning/evening period, category, optional reason, pending/approved/rejected state, timestamps, and optional decision note. Only pending requests can transition, and only to one terminal decision. Morning and evening periods split at noon; shift/leave overlap is calculated across real shift intervals, including overnight shifts. Pending leave is not passed to the optimizer.

Impact analysis reads current workspace employees, demand, rules, tasks, and the latest saved schedule assignments. It identifies assigned shifts/tasks intersecting the request and evaluates replacements for active status, role/skills, availability, other approved leave, coverage minima, schedule overlap/rest, daily count, and weekly-hour limits. It reports reasons and risk, not a promise that a candidate will be assigned.

Approved leave is included in matching schedule input snapshots and optimizer inputs. The independent post-solve validator also rejects assignments overlapping approved leave. `POST /api/v1/reoptimize` uses the current schedule period and returns assignment and metric differences on an optimal solve. If the solve is infeasible or errors, the existing valid schedule remains stored and is stale against the approved leave. Snapshot hashing omits an empty leave list to preserve hashes for pre-B06 schedules that had no leave data. The active `/time-off` route now consumes the v2 workflow; broader screen-by-screen cutover work remains tracked under B07.

B06 verification: 55 `backend_v2` tests passed using the existing backend virtualenv; one upstream Starlette/AnyIO deprecation warning remains. `compileall` and `git diff --check` also completed successfully. No Sentinel verification was run for B06.

### B07 implementation detail (in progress)

The first B07 cutover slice now treats `backend_v2/` as the only product API. The legacy `backend/` was not modified and is not part of the active frontend path.

Completed in this slice:

- Expanded `frontend/src/types.ts` for the v2 employee availability, shift,
  staffing-requirement, workspace, and schedule contracts. Backend-owned
  schedule provenance fields are represented without rebuilding schedules in
  the client.
- Expanded `frontend/src/api.ts` with workspace profile, employee update and
  soft-deactivation, shift-template, dated-shift, and staffing-requirement
  methods. Optimization still accepts only the v2 date window.
- Updated `useCurrentSchedule()` to retain the backend `is_stale` flag. Overview
  and Schedule keep the last valid roster visible while clearly labeling it
  stale and linking to a rebuild action.
- Replaced the Team prototype with a live workspace employee workflow: search,
  status filtering, sorting, create/edit, availability windows, soft
  deactivation, loading/error/empty states, and stale-schedule refresh.
- Replaced the active static Settings route with a persisted workspace profile
  form for name, location, timezone, and currency. Unsupported notification,
  account, business-type, and reset controls are no longer presented as live
  behavior.
- Removed hardcoded workspace and manager identity from the active AppShell;
  the shell reads the v2 workspace profile and uses a neutral manager label
  until the current authenticated user profile is connected to the shell.
- Added `ScheduleDemandSetup` so an empty workspace can create dated shifts and
  staffing requirements through v2 before generating its first schedule. If
  requirement creation fails, the newly created shift is rolled back; later
  refresh failures do not delete valid demand records.
- Added frontend regression coverage for the v2 API methods, Team, Settings,
  stale schedules, and demand setup.

B07 demand/task integration is now complete for the implemented local workflow:
Schedule manages reusable templates, template-backed/custom dated shifts,
staffing requirement edits/deletes including role/skill minimum maps, and
reloads the authoritative schedule after mutations. The manager-facing Tasks
page manages operational task records with optional employee assignment. Task
records are explicitly not treated as solver assignments. Publishing,
notifications, and production identity-provider integration are separate later
capabilities.

### SQLite identity and privacy foundation (implemented during build/test phase)

The product now has a local, SQLite-backed access and privacy foundation while
managed production database/deployment work remains deferred:

- Added local users, workspace memberships, hashed PBKDF2 password records,
  hashed opaque bearer sessions, and one-time expiring invitations.
- Added first-run owner bootstrap, login/logout/current-user endpoints, member
  listing, owner-only invitations, role changes, and membership revocation.
- Added typed request context and ContextVar-backed workspace scoping. Existing
  repositories no longer use a mutable per-request workspace singleton.
- Enforced owner/manager access on the current manager-facing operational APIs;
  employee accounts are denied broad team, leave, rule, and optimizer data until
  employee self-service is linked to a specific employee record.
- Added workspace audit activity, versioned no-store workspace export with demo
  exclusion, employee anonymization that scrubs serialized schedule history,
  retention policy, dry-run purge, bounded purge, and current-schedule
  preservation.
- Added frontend strict-auth support behind `VITE_AUTH_REQUIRED=true`, including
  first-run bootstrap, login, bearer request headers, session validation, and
  logout. Backend strict mode is enabled with `OPTISHIFT_AUTH_REQUIRED=true`.

This slice deliberately does not claim production-ready authentication,
guarded workspace deletion/tombstones, managed PostgreSQL, migrations,
backups, or restore verification. Workspace membership discovery and
authenticated switching are implemented. Workspace creation is now implemented;
deletion remains a separate secured-workflow/hardening slice.

### Employee self-service identity linking (implemented)

- Added optional `user_id` linkage to workspace employees with an additive
  SQLite migration that preserves existing employee rows.
- Added owner/manager link and unlink routes:
  - `POST /api/v1/employees/{employee_id}/link`
  - `DELETE /api/v1/employees/{employee_id}/link`
- Linking requires an active employee-role membership in the same workspace and
  prevents one account from being linked to multiple employee records there.
- Added employee-only self-service routes:
  - `GET /api/v1/me/employee`
  - `PATCH /api/v1/me/employee/availability`
  - `GET /api/v1/me/schedule`
  - `GET /api/v1/me/leave`
  - `POST /api/v1/me/leave`
- Self-service schedule responses include only the linked employee's own
  assignments and their referenced shifts. Leave creation derives the employee
  ID from the authenticated link and never trusts a client-supplied employee
  ID.
- Added the strict-auth frontend `EmployeePortal`, which replaces the manager
  dashboard for employee-role accounts and supports own schedule, availability,
  and time-off workflows.
- Added backend cross-role/linking tests and frontend self-service API tests.

Owner/member management UI for invitations, role changes, revocation, and
employee-account linking is now implemented in the active Team experience via
`WorkspaceAccessPanel`. The panel shows members, invites manager/employee
accounts, changes non-owner roles, revokes access, and links/unlinks employee
accounts for self-service. The backend remains authoritative for final-owner
protection and role validation.

Authenticated workspace selection is also implemented. `GET
/api/v1/auth/workspaces` returns active memberships with safe workspace profile
metadata, and the active shell uses that response to switch the validated
`X-OptiShift-Workspace` context. Stale local workspace IDs are not sent during
membership discovery, and logout clears the selected workspace.

Authenticated workspace creation is implemented through `POST
/api/v1/auth/workspaces`. The caller becomes the new workspace owner, and the
repository provisions the workspace, owner membership, default scheduling
rules, retention policy, and `workspace.created` audit event atomically. The
frontend selector includes the create form and selects the returned workspace.

Schedule publication/versioning is implemented. Generated schedules remain
manager drafts until `POST /api/v1/schedule/publish` explicitly publishes the
current fresh optimal schedule. Publication snapshots are immutable, versioned,
workspace-scoped, restart-persistent, auditable, and served to employee
self-service instead of unreviewed generated drafts. Repeated publication of
the same schedule is idempotent; a newer generated schedule does not replace
the active published version until explicitly published.

Schedule presentation/export is also implemented. The Schedule page can switch
between the roster grid, calendar, and coverage views with a saved-shift
inspector, while the backend exposes
`GET /api/v1/schedule/published/export` as a workspace-scoped, no-store CSV
attachment for the current published snapshot. The frontend download action
uses the authenticated API client and does not reimplement schedule data logic.

Time Off actor attribution is implemented for the manager and employee flows.
Each leave response carries `submitted_by` with the actor's stable user ID,
display name, and role. Manager/owner requests still identify the affected
employee through `employee_id`; employee self-service derives both values from
the authenticated employee link. Existing SQLite databases add the attribution
columns during repository initialization, while older records remain explicitly
marked as earlier/local records when no actor data exists.

The user-approved Forest & Sage redesign now replaces the live React styling
using `ui/optishift_redesign_demo.html` as its light/dark reference. It preserves
backend-owned schedules and existing forms rather than using static demo
values. The frontend adds persistent semantic themes, real audit activity and
pending-request badges, publication details, and responsive operational views;
no new backend contract or product dependency was needed for the redesign.
See `docs/UI_UX_SPEC.md` for the visual contract and acceptance limits.

Verification for this slice:

- `cd frontend && npm test -- --reporter=dot`: 17 files / 102 tests passed.
- `cd frontend && npm run build`: passed.
- `cd frontend && npm run lint`: passed with fifteen React reactivity warnings
  and no lint errors.
- `cd backend_v2 && PYTHONPATH=. ../backend/venv/bin/pytest -q`: 74 tests
  passed; one upstream Starlette/AnyIO deprecation warning remains.
- SQLite identity/privacy/self-service/workspace/publication verification:
  `backend_v2` now has 74 tests passing,
  including auth, roles, invitation replay protection, audit, export,
  anonymization, and retention behavior. Frontend auth API/build coverage is
  included in the frontend checks below.
- Local integration smoke passed with strict auth enabled against an isolated
  SQLite database: backend `127.0.0.1:8001` health, frontend
  `127.0.0.1:5173` delivery, owner bootstrap, workspace creation and discovery,
  initialized rules/retention, employee invitation/acceptance/linking,
  employee own-record leave creation, manager route denial (`403`), and forged
  workspace rejection (`401`). This earlier check was API-only; the redesign
  browser check is recorded separately below.
- Demand/task smoke passed against the running strict backend: template-backed
  shift creation copied staffing defaults, staffing requirements were updated
  with role/skill minima, and task create/update/list succeeded.
- Time Off actor smoke/tests passed: authenticated owner-created requests show
  the owner actor, employee self-service requests show the linked employee
  actor, and compatibility-mode records identify `Local development` without
  accepting actor data from the client.
- Schedule publication smoke passed: a fresh schedule was published as version
  1, repeated publication was idempotent, a newer generated draft did not
  replace the active published version until explicitly published, and the
  publication survived application restart.
- Chrome/Playwright redesign browser check passed using isolated SQLite data on
  backend/frontend ports 8002/5176: eight manager routes, theme persistence,
  desktop/390px document overflow, UI generation/publication/CSV, calendar and
  coverage inspector, Time Off record/approve and badge refresh, Settings
  header refresh, Login, and employee publication details. No captured page
  errors; dark active-pulse contrast measured 7.57:1.
- Remaining gate: user side-by-side visual acceptance. No automated pixel-diff
  certification or new Sentinel run was performed. Broader browser edge cases
  and a provider-neutral notification contract remain follow-up work, not
  completed capabilities.

## 9. Error handling, correctness, and security requirements

- No fake schedules, hardcoded optimization outputs, or frontend-side duplicate business/optimization calculations.
- Never overwrite the last valid schedule after invalid input, solver error, infeasible result, or failed independent validation.
- Return enough structured diagnostics for the UI to explain what could not be scheduled without exposing stack traces.
- Validate time ranges, dates, IDs, nonnegative rates/weights, availability, and employee references at the API boundary.
- Ensure CORS is restricted to configured local/deployment origins before production; do not use wildcard credentialed CORS as a production setting.
- Avoid logging employee leave reasons or other unnecessary personal details. Keep secrets/configuration outside source code.
- Define reset as a deliberate demo-only operation; any future workspace reset must be separately designed and guarded.
- Make current schedule and comparison IDs visible in responses so stale comparisons cannot be mistaken for the latest run.

## 10. Decisions to confirm before implementation

This plan assumes the current React UI is retained, the backend is rebuilt cleanly, the Python/FastAPI/PuLP stack is used for compatibility, and local SQLite persistence is appropriate for the first release. It defines a normal workspace separate from demo data and a server-owned input model for optimization. Authentication/multi-user support, hosted deployment, and production database hosting remain separate decisions unless they are needed for the intended release.

The next step after review is to approve the clean-slate backend scope and acceptance criteria. Implementation should then begin in a fresh backend package with a controlled cutover to the UI only after API and feature parity checks pass. No backend work is started by this document.
