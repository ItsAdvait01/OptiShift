# Current State

Current phase: P08 (original product roadmap) / B07 (backend_v2 UI contract integration)
Status: B07 core workflows and the approved Forest & Sage redesign are verified locally; operational hardening remains in progress

Clean-slate backend rebuild:
- Backend-specific phases are tracked in `docs/BACKEND_IMPLEMENTATION_REPORT.md`.
- B01 — Greenfield foundation: Complete. New isolated `backend_v2/` package
  provides FastAPI app/configuration, SQLite workspace persistence, health and
  workspace profile endpoints. It has no imports from legacy `backend/`.
- B02 — Workspace domain data: Complete. Added employee/availability, shift
  template, dated shift, staffing requirement, task, and scheduling-rule
  models, SQLite persistence, validation, and CRUD APIs.
- B03 — New optimization engine: Complete. Added an independent PuLP/CBC MILP
  engine, per-role/per-skill minimum headcounts, weighted objectives,
  diagnostics, schedule metrics, and post-solve validator.
- B04 — Schedule lifecycle: Complete. Added workspace-owned generation,
  persisted run outcomes and exact input snapshots, current-schedule API,
  stale-input detection, and last-valid preservation.
- B05 — Baseline and demo: Complete. Added deterministic manual baseline,
  signed comparisons tied to current schedules, fixed seven-person demo data,
  and isolated demo run/comparison/reset APIs.
- B06 — Leave and re-optimization: Complete. Added persistent leave requests,
  one-way approve/reject decisions, impact and replacement analysis, approved-
  leave optimizer constraints, and before/after schedule diffs.
- B02 verification: 13 backend_v2 tests passed using the existing backend virtualenv;
  one upstream Starlette/AnyIO deprecation warning was reported.
- B03 verification: 31 backend_v2 tests passed (including 18 optimizer tests) using the existing backend virtualenv;
  one upstream Starlette/AnyIO deprecation warning was reported.
- B04 verification: 41 backend_v2 tests passed (including 10 schedule lifecycle tests) using the existing backend virtualenv;
  one upstream Starlette/AnyIO deprecation warning was reported.
- B05 verification: 45 backend_v2 tests passed using the existing backend
  virtualenv; one upstream Starlette/AnyIO deprecation warning was reported.
- B06 verification: 55 backend_v2 tests passed using the existing backend
  virtualenv; one upstream Starlette/AnyIO deprecation warning was reported.

Completed:
- Product blueprint
- Stitch UI/UX
- P01 — Project foundation, dev contract, docs, health endpoint, frontend shell
- P02 — Core data models, employee API, service layer, backend tests, Sentinel verification
- P03 — Optimization engine: PuLP/CBC binary-assignment model, hard constraints
  H1–H6, weighted soft objectives (cost/extras/prefs/balance), post-solve
  validator, POST /api/v1/optimize, 18 new tests (28 total passing), Sentinel
  verification
- P04 — Frontend foundation + core UI: Stitch-faithful theme/shell/routing,
  6 pages, single API client, real team + optimization integration, honest
  loading/empty/error states, 18 frontend tests, Sentinel verification
- P05 — Schedule + dashboard integration: backend-owned current schedule
  (`ScheduleService`, stored on optimal, `GET /api/v1/schedule`), Schedule
  page renders the authoritative copy with generated timestamp, Overview
  shows schedule-derived coverage/cost/extra-hours/balance + health +
  activity, Money Saved honestly still "—" (P06). 35 backend + 31 frontend
  tests passing, Sentinel verification
- P06 — Demo Mode and workspace baseline comparison frontend integration.
- P07 — Time Off, leave impact, decisions, and re-optimization frontend
  integration with B06.

Current work:
- P08 — Rules page now loads/saves the persisted backend rule profile, exposes
  supported hard limits/overtime/objective weights, and warns when changes
  stale a saved schedule. Focused P08/API tests pass; backend v2 suite passes.
- B07 — `backend_v2` is the canonical product backend. The first cutover slice
  now wires the v2 workspace/employee API boundary, stale schedule state,
  live Team and Settings workflows, backend-owned dated-shift and staffing
  setup for empty workspaces, and neutralizes hardcoded workspace identity in
  the active shell. Frontend and backend verification for this slice is green.
- SQLite security/privacy foundation — local users, bearer sessions,
  memberships, invitations, owner/manager/employee role gates,
  request-scoped workspace context, audit activity, privacy export,
  anonymization, and retention dry-run/purge are implemented and tested.
  Strict auth can be enabled with `OPTISHIFT_AUTH_REQUIRED=true` and the
  matching frontend gate with `VITE_AUTH_REQUIRED=true`.
- Employee self-service foundation — optional employee/account linking,
  owner/manager link and unlink operations, own-record-only profile,
  availability, schedule, and leave APIs, plus the strict-auth EmployeePortal
  are implemented and tested.
- Owner/member management UI — the active Team experience now supports member
  listing, manager/employee invitations, role changes, revocation, and
  employee-account linking/unlinking through the backend access APIs.
- Authenticated workspace selection — active memberships now include safe
  workspace display metadata, the shell exposes a real workspace selector, and
  switching revalidates the selected membership before remounting scoped pages.
- Workspace creation — authenticated users can create an isolated workspace;
  the caller becomes its owner and the backend atomically provisions default
  rules, retention settings, and a `workspace.created` audit event.
- Demand and task workflows — Schedule now manages reusable templates, dated
  shifts, staffing requirements, and stale-after-mutation behavior even after a
  schedule exists. A manager-facing Tasks page now supports operational task
  CRUD and employee assignment.
- Schedule publication — generated schedules are now manager drafts until an
  owner/manager explicitly publishes them. Immutable publication versions,
  publication history, current published head, audit events, and employee
  published-only self-service visibility are implemented.
- Schedule presentation/export — Schedule supports roster-grid, calendar, and
  coverage views with a saved-shift inspector. The current published snapshot
  can be downloaded through the authenticated CSV export route and
  Schedule-page action.
- Time Off actor attribution — manager/owner-entered requests expose the
  authenticated submitter while retaining the affected employee ID; employee
  self-service derives both the employee and submitter from the linked account.
- Approved UI redesign — the live React app now follows the Forest & Sage
  concept in `ui/optishift_redesign_demo.html`, including persistent light/dark
  themes, the grouped sidebar/topbar, Overview panels, Schedule views, Time Off
  cards, compact Team roster, and themed operational forms/Login/EmployeePortal.
  Dashboard activity, pending-request badges, workspace identity/currency, and
  publication metadata use real backend data, not the static concept's values.
- Local integration gate — strict-auth backend and frontend are running
  together on ports 8001 and 5173; owner/invite/link/employee self-service,
  workspace creation, template-backed demand, staffing updates, task CRUD, and
  schedule publication/versioning
  were smoke tested against isolated SQLite data.
- Browser redesign gate — isolated Chrome/Playwright checks passed eight manager
  routes, theme persistence, 390px mobile overflow checks, build/publish/CSV,
  calendar/coverage/inspector, Time Off recording/approval and badge refresh,
  Settings header refresh, Login, and employee published-version display.
- Main-app contrast follow-up — the user reported unreadable dark Login on
  5173 despite the earlier isolated check. Reproduced stale generated Tailwind
  styles, restarted the main Vite process, and added explicit config resolution
  and a config-change restart guard. Atomic theme changes prevent transient
  button contrast loss. The workspace browser check now verifies actual
  Login/setup/error contrast on 5173 at 1440px/390px: 5.29:1 minimum light,
  6.39:1 minimum dark. User-approved local test-owner reset and UI login passed;
  no credentials are stored in project files.
- Next operational focus — obtain side-by-side visual acceptance of the live
  redesign against the approved concept, then continue authorized B07 hardening.
  No automated pixel-diff certification was run. Notifications and production
  infrastructure remain deferred.
- Production-readiness planning — `docs/PRODUCTION_READINESS_PLAN.md` records
  the recommended managed PostgreSQL 16+ production database, SQLite local/test
  boundary, OIDC/MFA direction, deployment/secrets/backups setup, security and
  privacy audit scope, recovery targets, notification outbox design, and launch
  sequence. No production infrastructure was created.
- Scope decision — the restaurant camera/Restaurant Signals pilot is paused.
  Current work is limited to completing OptiShift's own production setup,
  including PostgreSQL, deployment, authentication, security audits, backups,
  monitoring, and the general notification system. No camera connector,
  computer-vision, or restaurant-pilot work should begin until that setup is
  complete and the pilot is explicitly restarted.
 - Phase 1 database gate — `docs/PHASE_1_DATABASE_READINESS.md` records the
  PostgreSQL readiness audit. The initial seven-repository SQLite coupling now
  runs through a shared SQLite/PostgreSQL boundary. Versioned `001_initial`
  migration, local-only Compose service, non-superuser application role, and
  PostgreSQL row-locking publication path are implemented. The full suite is
  green on both engines: 75 SQLite tests and 75 PostgreSQL tests, including
  tenant, role, privacy, rollback, restart, and concurrency checks. The local
  Phase 1 gate passes; OCI staging remains pending region, budget, service,
  retention, recovery, and identity decisions.
- Docker runtime setup — Docker Desktop was selected for Phase 1. Its download
  completed after the interactive installation requirement was handled. Docker
  CLI/engine are now available. A local-only PostgreSQL 16 Compose definition
  was added at `backend_v2/docker-compose.postgres.yml`; the service was verified
  healthy on `127.0.0.1:55432` and separates the bootstrap account from the
  `optishift_app` role used by FastAPI.
- Paused at user request (2026-10-27): PostgreSQL container stopped gracefully
  (exit 0); its named volume and SQLite files are preserved. No listeners remain
  on OptiShift ports 55432, 8001, 8002, 5173, or 5176. This was superseded by
  the local Phase 2 staging rehearsal on 2026-10-29.
- Phase 2 local staging gate — `docs/PHASE_2_LOCAL_STAGING.md` records the
  production-shaped local runtime. A non-root read-only API container uses the
  PostgreSQL application role with strict auth, exact CORS, readiness checks,
  baseline security headers, and a localhost-only database binding. SQLite and
  PostgreSQL suites each passed 78 tests, and a SQL backup/restore drill passed.
- Local staging runtime is currently available on API `127.0.0.1:8002` and
  PostgreSQL `127.0.0.1:55433`; its named volume is preserved. Credentials are
  kept in the ignored `backend_v2/.env.local-staging` file.
- Schedule change review — the backend now compares the current draft with the
  published schedule or compares two immutable published versions. It returns
  assignment changes, cost/hour/coverage deltas, explanations, and task-impact
  findings using captured task snapshots. The Schedule page exposes draft
  preview, publication-history “View changes,” and explicit task-review flags.
- Scheduling Co-pilot intake — manager-only natural-language interpretation and
  confirmation now support temporary overtime, daily-hours, rest, and
  daily-shift-count rules. Interpretation does not mutate data; confirmation
  persists an audited directive with an explicit date/week scope. Effective
  directives are applied by the backend optimizer and captured in schedule
  input snapshots. The Schedule page includes the review-and-confirm panel.
- Workforce import — the Schedule Co-pilot now previews pasted CSV/TSV employee
  data, normalizes common column aliases, parses skills and day/time
  availability, reports row-level errors, and requires explicit confirmation
  before creating roster records. Image/OCR ingestion remains future work.
- Floci cloud rehearsal — future cloud integration tests will use Floci OCI first
  (`localhost:4599`) and Floci AWS later (`localhost:4566`) for no-bill local
  Object Storage, queue, secrets, encryption, and provider-comparison labs.
  Floci is not running and does not replace real OCI staging.

Next phases:
 - Production setup Phase 1: **passed** local PostgreSQL, migration, dual-engine,
  tenant, role, privacy, rollback, and concurrency gates.
  - Production setup Phase 2 local gate: **passed** runtime, strict-auth,
   CORS, security-header, dual-engine, least-privilege, and backup/restore
   checks. OCI staging remains deferred pending region, capacity, cost,
   retention, recovery, and identity decisions.
- Backend rebuild: continue B07 only where required by production setup and
  remaining UI contract integration.
- Security follow-up: guarded workspace deletion/tombstones and stronger
  transaction-level audit writes.
- Original product roadmap: P09 — Testing + Sentinel Verification + Hardening
  after P08 acceptance.

Current schedule (P05 frontend / B04 clean backend):
- The active frontend uses the configured API base (default port 8001) and
  `useCurrentSchedule` for Overview and Schedule.
- The new `backend_v2` stores runs and the current valid schedule in SQLite;
  only optimal results replace it, and `GET /api/v1/schedule` returns a stale
  flag. Frontend cutover from the legacy API remains B07.
- Overview consumes B05 current-workspace comparison data; savings remains
  unavailable until a valid comparison exists. The separate Demo Mode page
  consumes the isolated B05 fixture/run/comparison/reset APIs. P07 Time Off
  consumes B06 leave/impact/decision/re-optimization endpoints; broader screen
  cutover remains B07.
- P08 Rules page reads and saves supported values at `GET|PUT /api/v1/rules`.
  Rule persistence is tested; broader screen-by-screen API cutover remains
  B07.
- B07/redesign tests: backend_v2 78 passed; frontend 102 passed across 17 test
  files; frontend typecheck/build passed; lint passed with fifteen React
  reactivity warnings and no errors.
- Latest schedule-review verification: backend_v2 **83 passed** and frontend
  **104 passed**; frontend production build passed.
- Latest Co-pilot verification: backend_v2 **87 passed** and frontend **107
  passed**; frontend production build passed.
- Latest workforce-import verification: backend_v2 **89 passed** and frontend
  **109 passed**; frontend production build passed.

Comparison and demo (B05): workspace comparisons use the schedule's captured
inputs and are hidden when that schedule is stale or superseded. Demo fixture,
run, comparison, and reset are isolated from normal workspace records.

Leave (B06): pending requests do not affect optimization. Approved requests are
captured in schedule input snapshots and enforced by optimizer eligibility and
post-solve validation. Re-optimization returns a real assignment/metrics diff
when optimal; an infeasible attempt preserves the last valid schedule and
leaves it marked stale.

Objective weights (B03/P08, defined in `backend_v2/app/models/domain.py` and
consumed by `backend_v2/app/optimizer/`):
- labor cost 1.0, extra hours 10.0 (normally 0: H3 hard-caps hours),
  preferences 0.0 (P02 model has no preference data), balance 0.5.
- PuLP pinned to 2.8.0 (bundles CBC; PuLP 4.x ships no solver binary).

Known issues:
- Sentinel V1 blueprint verifier returns NOT_APPLICABLE for LAYER_BOUNDARY/DEPENDENCY_RULE/BLUEPRINT_FRESH due to sentinel.yaml schema mismatch. CIRCULAR_DEPENDENCY check PASSED.
- Sentinel V1 API_EXISTENCE verifier returns internal ERROR for route checks (not a project failure; endpoints proven by passing tests + live API calls).
- Sentinel V1 analyze returns PARTIAL with 3 TSX parser warnings on new P04 pages (they compile under tsc/vite/vitest — parser limitation, not a defect).
- The legacy backend and its port-8000 lifecycle are historical only. Product
  development uses `backend_v2` on port 8001.

Last verification:
- Backend v2: 74 tests passed for B06/B07/security/self-service/workspace/
  publication foundation
  (`PYTHONPATH=. ../backend/venv/bin/pytest -q`); one upstream Starlette/AnyIO
  deprecation warning.
- Frontend B07/redesign slice: 102 tests passed across 17 files
  (`npm test -- --reporter=dot`); `npm run build` passed; `npm run lint` passed with
  fifteen warnings and no errors.
- Chrome/Playwright browser automation passed against an isolated strict-auth
  backend/frontend pair on ports 8002/5176. It verified manager routes and key
  forms/actions, employee publication metadata, both themes, and responsive
  layouts with no page errors. The dark active pulse slot measured 7.57:1
  contrast. See `docs/UI_UX_SPEC.md` for scope and visual-acceptance limitations.
- Local API/server smoke: backend `/health` and frontend `/` served; strict
  owner → create workspace → switch → invite → accept → link → employee
  self-service flow passed, with employee manager-route `403`, forged workspace
  `401`, template-backed shift creation, staffing update, task CRUD, and
  schedule publication/versioning checks. Time Off responses now include the
  authenticated submitter actor for both manager and employee submissions.
- A fresh isolated strict-auth API flow also passed workspace creation, demand,
  task creation, publication version 1, employee published-schedule visibility,
  employee leave creation, manager-route `403`, and published CSV export.
- Historical Sentinel result (not rerun for the redesign): scan SUCCESS,
  analyze PARTIAL (5 TSX parser warnings; code compiles), CIRCULAR_DEPENDENCY
  PASS, P05 schedule symbols PASS.
- Latest local staging verification: backend_v2 78 SQLite tests and 78
  PostgreSQL tests passed; frontend 102 tests and production build passed.
  Local staging API is served at `http://127.0.0.1:8002` and the frontend at
  `http://127.0.0.1:5176`.
