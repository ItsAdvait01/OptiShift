# OptiShift - Developer Handoff

## Local Phase 2 staging gate — 2026-10-29

- Local production-shaped staging is implemented and passed. See
  `docs/PHASE_2_LOCAL_STAGING.md` for the acceptance criteria and evidence.
- The compose stack is currently running from `backend_v2/`:
  - API: `http://127.0.0.1:8002`
  - PostgreSQL: `127.0.0.1:55433`
  - Compose file: `backend_v2/docker-compose.local-staging.yml`
- The API container is non-root (`optishift`) with a read-only root filesystem;
  FastAPI uses the least-privilege `optishift_app` database role.
- Local HTTP smoke, exact CORS, strict auth, readiness/migration reporting,
  security headers, container health, and backup/restore passed.
- Full backend verification passed on both engines: **78 SQLite tests** and
  **78 PostgreSQL tests** using isolated schemas and the app role.
- The local staging PostgreSQL volume and private credentials are preserved.
  Do not commit `backend_v2/.env.local-staging` or `.local-staging/` artifacts.
- Stop without deleting data:
  `docker compose --env-file .env.local-staging -f docker-compose.local-staging.yml down`
- OCI provisioning is still deferred until region, managed PostgreSQL tier,
  budget, retention, RPO/RTO, and identity decisions are confirmed.

## Local staging resume commands

```bash
cd /Users/satyawanambre/opti-shift/backend_v2
docker compose --env-file .env.local-staging \
  -f docker-compose.local-staging.yml up --build -d
cd ../frontend
VITE_API_URL=http://127.0.0.1:8002 VITE_AUTH_REQUIRED=true \
  npm run dev -- --host 127.0.0.1 --port 5176
```

Open `http://localhost:5176`. The API readiness endpoint is
`http://127.0.0.1:8002/ready`.

## Goal

Continue building OptiShift against `backend_v2` as the canonical product
backend. The latest requested change replaces the live React UI with the
user-approved Forest & Sage design from `ui/optishift_redesign_demo.html` in
both light and dark modes while preserving real data and existing workflows.
Implementation and local regression/browser checks are complete; exact visual
acceptance remains a side-by-side user review, not a pixel-diff certification.

The user has explicitly paused the restaurant camera/Restaurant Signals pilot.
Finish the core OptiShift production setup first; do not implement camera
connectors, computer vision, or pilot-specific notifications during this phase.

Repository: `/Users/satyawanambre/opti-shift`, branch `xyz2`, base revision
`ebb4337`. Changes are uncommitted. The worktree already contained broad B07
work and unrelated untracked helpers; nothing was reset, committed, or pushed.

The user explicitly decided to keep SQLite for building/testing. Local
PostgreSQL is now also available for staging rehearsal. Managed PostgreSQL,
OCI deployment, production identity, and external identity-provider integration
remain deferred until final hardening/deployment.

## Current state

### Latest fix: unreadable dark Login on the main app

- The user's screenshot was reproduced on `http://localhost:5173`: its warm
  Vite/PostCSS process retained old light palette utilities while new dark
  variables/text were active. The earlier fresh-server check on 5176 did not
  catch this; do not use that check as proof that 5173 renders correctly.
- Restarted the main Vite server with the same strict-auth/backend settings.
  Added explicit Tailwind `@config` and a tested Vite config-change restart
  guard in `frontend/theme-config-reload.ts` to avoid retaining old utilities.
- Dark surfaces/text now render together. Shared helper text is darker in light
  mode; theme switching suppresses transitions for an atomic color change,
  avoiding a second observed transient button contrast failure.
- Added `frontend/check-theme-contrast.mjs` (`npm run test:theme`), measuring
  actual rendered text/input/button/error colors, theme token agreement,
  login/owner-setup forms, switching/reload persistence, and 1440px/390px widths
  on the user-facing app. It passed against 5173: minimum checked contrast
  **5.29:1 light / 6.39:1 dark**. Both desktop/mobile dark screenshots were
  inspected. See `frontend/README.md` for the optional browser-test runtime.
- With explicit user approval, reset only the local test owner's password and
  revoked that account's old sessions. Real UI sign-in and sign-out on 5173
  passed. Credentials were not saved to source, documentation, or test fixtures.
- Latest frontend checks: **102 tests / 17 files**, typecheck/build passed,
  lint completed with the same 15 existing warnings and no errors.

### Completed today

- `backend_v2` remains the only product backend; legacy `backend/` was not
  modified.
- B07 frontend cutover slice is implemented:
  - live Team employee workflow,
  - live workspace Settings,
  - stale schedule visibility,
  - empty-workspace dated shift and staffing setup,
  - neutral active shell workspace identity,
  - isolated Demo Mode.
- SQLite identity/access foundation is implemented:
  - users,
  - workspace memberships,
  - owner/manager/employee roles,
  - PBKDF2 password hashes,
  - hashed bearer sessions,
  - owner bootstrap,
  - login/logout/current-user,
  - one-time expiring invitations,
  - owner member role changes/revocation,
  - validated `X-OptiShift-Workspace` selection,
  - request-scoped ContextVar workspace context.
- Manager-facing routes require owner or manager role. Employee accounts are
  denied broad operational data and use the implemented employee-account link
  for own-record-only self-service.
- SQLite audit/privacy foundation is implemented:
  - append-only audit events,
  - `GET /api/v1/activity`,
  - versioned owner-only workspace export with `Cache-Control: no-store`,
  - employee anonymization including serialized schedule/comparison scrubbing,
  - retention policy,
  - dry-run and bounded purge,
  - current schedule protection during purge.
- Frontend strict-auth flow is implemented behind:
  - backend: `OPTISHIFT_AUTH_REQUIRED=true`
  - frontend: `VITE_AUTH_REQUIRED=true`
- Employee self-service identity linking is implemented:
  - optional employee `user_id`,
  - owner/manager link and unlink routes,
  - linked employee profile/availability/schedule/leave APIs,
  - strict-auth `EmployeePortal` frontend.
- Owner/member management UI is implemented in `Team` through
  `WorkspaceAccessPanel`:
  - member list,
  - manager/employee invitations,
  - role changes,
  - non-owner revocation,
  - employee account link/unlink.
- Authenticated workspace selection is implemented:
  - `GET /api/v1/auth/workspaces` returns active memberships with workspace
    display metadata,
  - the shell exposes a real workspace selector,
  - stale local workspace IDs are replaced with a valid active membership,
  - switching revalidates the current membership and remounts scoped pages,
  - logout clears both the bearer token and selected workspace ID.
- Demand management is implemented in the active Schedule workflow:
  - reusable shift-template create/edit/deactivate,
  - template-backed and custom dated-shift creation,
  - dated-shift edit/delete,
  - staffing requirement edit/delete including role and skill minimum maps,
  - demand editor remains visible after a schedule exists and reloads the
    authoritative schedule so input changes become stale state.
- Operational task management is implemented at `/tasks`:
  - list/create/edit/delete,
  - optional active-employee assignment,
  - required skills, criticality, priority, and replacement policy,
  - explicit UI copy that tasks are leave-impact records, not solver
    assignments.
- Schedule publication is implemented:
  - generated schedules remain manager drafts until explicit publish,
  - `POST /api/v1/schedule/publish` publishes only a current, fresh, optimal
    schedule,
  - publication is idempotent for the same schedule,
  - immutable version history and active published head are persisted,
  - `schedule.published` is audited,
  - employee self-service reads the current published snapshot and shows no
    unreviewed draft before the first publication.
- Schedule presentation/export is implemented:
  - Schedule supports grid, calendar, and coverage views plus a selected-shift
    inspector without changing the backend-owned schedule source.
  - `GET /api/v1/schedule/published/export` returns a no-store CSV attachment
    for the current published snapshot.
  - The Schedule page exposes an authenticated published-schedule CSV download.
- Workspace creation is implemented:
  - `POST /api/v1/auth/workspaces` creates an isolated workspace,
  - the authenticated caller becomes its owner,
  - default scheduling rules and retention policy are provisioned in the same
    SQLite transaction,
  - a `workspace.created` audit event is recorded without sensitive metadata,
  - the selector creates the workspace and automatically selects it.
- Time Off wording and actor attribution are implemented: managers/owners record
  time off on behalf of an affected employee and responses expose the
  authenticated submitter. EmployeePortal submissions derive both identities
  from the linked account; older records remain explicitly unattributed.
- The approved Forest & Sage redesign is implemented across the active shell,
  Overview, Schedule, Team, Time Off, Rules, Settings, Tasks, Demo Mode, Login,
  EmployeePortal, and operational forms. Original Stitch assets are preserved.
  - Shared semantic tokens cover both themes; `optishift.theme` persists the
    choice and the HTML entry initializes it before paint.
  - Recent activity, pending-request badges, publication/version display,
    workspace identity, and currency remain backend-owned data.
  - Successful API mutations refresh supporting data and workspace headers.
  - Notifications remain disabled, without a fake unread indicator.
  - Existing generation, publication/history, published CSV, demand/template,
    comparison, CRUD, account, and employee self-service workflows remain.
- Local integration smoke is now proven against the running pair:
  - backend `http://127.0.0.1:8001`, strict auth enabled,
  - frontend `http://localhost:5173`, configured for the backend,
  - owner bootstrap and workspace discovery,
  - employee invitation acceptance and roster-account linking,
  - employee own-record access and leave creation,
  - employee denial from manager routes (`403`),
  - forged workspace selection rejected (`401`).
  - workspace creation returned an owner membership, empty domain data,
    initialized rules/retention, and an audit event.
  - template-backed shift creation, staffing requirement update, and task
    create/update/list flows passed.
  - schedule publication returned version 1, repeated publication was
    idempotent, and the published head remained stable across a backend restart.

### Incomplete

- Guarded workspace deletion/tombstone/reprovision flow.
- Audit writes are currently recorded after repository mutations rather than
  being atomically committed in the same database transaction.
- Notifications and delivery status/history.
- Exact visual acceptance against the static concept; screenshots were inspected
  but no automated pixel-diff baseline was produced.
- Broader browser edge cases for workspace switching, invitations, member-role
  changes, and every advanced form. These have API/component coverage; the
  redesign browser smoke is not exhaustive end-to-end coverage of every control.
- Production identity provider, managed database, migrations, backups, and
  restore verification.

## Important files

### Backend

- `backend_v2/app/main.py` — canonical app wiring, auth/compliance repositories,
  route protection, CORS headers.
- `backend_v2/app/core/context.py` — default workspace ID and request context.
- `backend_v2/app/core/auth.py` — bearer session and role dependencies.
- `backend_v2/app/core/config.py` — SQLite/auth environment settings.
- `backend_v2/app/data/auth_repository.py` — users, sessions, memberships,
  invitations, workspace selection.
- `backend_v2/app/data/compliance_repository.py` — audit, export,
  anonymization, retention.
- `backend_v2/app/data/domain_repository.py` — workspace domain data and
  request-scoped workspace filtering.
- `backend_v2/app/data/schedule_repository.py` — persisted schedule lifecycle.
- `backend_v2/app/services/schedule_service.py` — schedule generation,
  publication, versioning, and published CSV generation.
- `backend_v2/app/api/schedule.py` — schedule generation/publication/version/
  export routes.
- `backend_v2/app/api/auth.py` — local authentication/membership routes.
- `backend_v2/app/api/self_service.py` — linked employee own-record routes.
- `backend_v2/app/api/compliance.py` — activity/privacy/retention routes.
- `backend_v2/tests/test_auth_api.py` — auth, role, invitation, owner, and
  workspace-selector tests.
- `backend_v2/tests/test_compliance_api.py` — export, anonymization, and
  retention tests.
- `backend_v2/tests/test_schedule_publishing.py` — publication lifecycle and
  published CSV export tests.
- `backend_v2/tests/test_leave_api.py` and `backend_v2/tests/test_auth_api.py` —
  leave lifecycle, actor attribution, and employee self-service access tests.

### Frontend

- `frontend/src/api.ts` — v2 API client, bearer token and workspace headers.
- `frontend/src/theme.ts`, `frontend/src/index.css`,
  `frontend/tailwind.config.js`, `frontend/index.html` — shared theme preference,
  light/dark tokens, responsive components, and pre-paint theme setup.
- `frontend/src/useOperations.ts` — independently loaded leave/activity/
  publication supporting data, with mutation/focus refresh and scoped errors.
- `frontend/src/App.tsx` — strict-auth gate and logout flow.
- `frontend/src/pages/Login.tsx` — local owner bootstrap/login UI.
- `frontend/src/pages/EmployeePortal.tsx` — linked employee self-service UI.
- `frontend/src/components/WorkspaceAccessPanel.tsx` — owner/manager member,
  invitation, role, revocation, and employee-link controls.
- `frontend/src/components/AppShell.tsx` — approved sidebar/topbar, real workspace
  controls, live pending badge, theme toggle, and responsive logout.
- `frontend/src/pages/Overview.tsx` — live hero/metrics, weekly pulse, attention,
  staffing bars, audit activity, and preserved backend baseline comparison.
- `frontend/src/pages/Team.tsx` — live employee workflow.
- `frontend/src/pages/Settings.tsx` — live workspace profile.
- `frontend/src/pages/Schedule.tsx` — demand setup, grid/calendar/coverage views,
  selected-shift inspector, publication controls, and CSV download.
- `frontend/src/pages/Schedule.test.tsx` — publication, currency, calendar,
  coverage/inspector, and published-CSV-with-newer-draft coverage.
- `frontend/src/api.test.ts` — API client and published CSV coverage.
- `frontend/src/components/ScheduleDemandSetup.tsx` — dated demand setup.
- `frontend/src/components/ShiftTemplateManagement.tsx` — reusable template
  CRUD within Schedule.
- `frontend/src/pages/Tasks.tsx` — manager-facing operational task CRUD.

### Documentation

- `docs/BACKEND_IMPLEMENTATION_REPORT.md` — detailed implementation log.
- `docs/SECURITY_PRIVACY_PLAN.md` — SQLite security/privacy plan and deferred
  production phase.
- `docs/API_CONTRACT.md` — current API contract.
- `docs/ARCHITECTURE.md` — current architecture.
- `docs/UI_UX_SPEC.md` — approved reference, theme/layout contract, browser
  verification, and remaining visual-acceptance gate.
- `docs/PRODUCTION_READINESS_PLAN.md` — recommended managed PostgreSQL,
  production setup, security/privacy audit scope, backups/recovery, notification
  architecture, and launch sequence. Planning only; no infrastructure changed.
- `CURRENT_STATE.md` — current phase and verification summary.
- `AGENTS.md` — mandatory repository rules.

## Checks actually run

From `backend_v2/`:

```bash
PYTHONPATH=. ../backend/venv/bin/pytest -q
```

Result: **74 tests passed**, with one upstream Starlette/AnyIO deprecation
warning.

```bash
PYTHONPATH=. ../backend/venv/bin/python -m compileall -q app
git diff --check
```

Result: passed.

From `frontend/`:

```bash
npm test -- --reporter=dot
```

Result: **17 test files / 102 tests passed**.

```bash
npm run build
```

Result: passed, including the `tsc -b` TypeScript check and Vite production build.

```bash
npm run lint
```

Result: passed with 15 React reactivity warnings and no lint errors.

The local API smoke used an isolated temporary SQLite database and did not
write credentials or tokens into the repository. No commit was created.
Existing unrelated untracked helper scripts, `backend/venv/`, and the
untracked `backend_v2/` tree were preserved.

The earlier isolated strict-auth API smoke also passed the complete core flow:
workspace creation/switching, invitation acceptance, employee linking, demand,
task creation, optimization, publication version 1, employee published-schedule
visibility, employee leave creation, employee manager-route denial (`403`), and
published CSV export. That API smoke did not run browser automation.

### Redesign browser check

The latest Chrome/Playwright check **passed**, with no captured page errors:

- Eight manager routes rendered; desktop and 390px mobile checks found no
  document overflow (wide schedule panels scroll internally).
- Light/dark switching, reload persistence, and dark active-pulse contrast
  **7.57:1** passed.
- UI generation → publication → authenticated published CSV download passed.
- Calendar, coverage view, and assignment inspector passed.
- Manager Time Off recording/approval passed, including the live pending badge.
- Settings save refreshed the workspace header without a page reload.
- A fresh Login preserved the selected theme; linked employee self-service
  showed published-version metadata.

This used the isolated backend/frontend on ports **8002/5176** and a temporary
SQLite database. The script and screenshots are outside the repository at
`/var/folders/jt/jc5y3rp52bn15xhcnsk0t1jh0000gn/T/omnirush/`:

```bash
node "/var/folders/jt/jc5y3rp52bn15xhcnsk0t1jh0000gn/T/omnirush/redesign-browser.mjs"
```

The script uses the existing cached Playwright and installed Google Chrome;
no frontend dependency was added. These are ephemeral local verification
artifacts, not a portable committed end-to-end test suite. No credentials or
tokens were copied into repository documentation.

Two test-harness selectors were corrected before the successful final run:
the assignment button query and the Time Off card query (replacement candidate
names also occur in other cards). No failing check is being counted as passed.
Sentinel was not rerun for this redesign.

## Decisions

- Keep SQLite during build/testing.
- Treat `backend_v2` as canonical.
- Treat `ui/optishift_redesign_demo.html` as the approved light/dark reference;
  preserve the older Stitch assets and never use mock values as live data.
- Do not modify or revive the legacy backend.
- Use local bearer sessions only as a build/test identity layer.
- Enable strict auth explicitly with environment flags until the frontend login
  flow becomes the default product path.
- Do not expose broad operational data to employee accounts before linking a
  user to a specific employee record.
- Defer production database/deployment/recovery infrastructure to final
  hardening.

## Next session: first action

Open `http://localhost:5173` (or the isolated verification app at
`http://localhost:5176`) and review Overview, Schedule, Time Off, and Team beside
`ui/optishift_redesign_demo.html` in both themes. Request visual acceptance or
make only the concrete adjustments the user identifies; do not switch palettes.

After visual acceptance, continue only the next authorized B07 task. Additional
browser edge cases and a provider-neutral notification contract remain possible
follow-ups, not implemented features. Production PostgreSQL, external identity,
deletion/tombstones, and backup/restore remain deferred final-hardening work.

The production-readiness investigation is now summarized in
`docs/PRODUCTION_READINESS_PLAN.md`. The recommended database is managed
PostgreSQL 16+ for production and SQLite remains local/test-only. The next
session should confirm provider, region, retention, RPO/RTO, identity provider,
and notification channel before implementation. The camera pilot remains
deferred until the core product is deployed and stable.

### Current production-setup gate

Phase 1 is recorded in `docs/PHASE_1_DATABASE_READINESS.md`. The shared
SQLite/PostgreSQL boundary, versioned `001_initial` migration, local-only
PostgreSQL 16 Compose service, non-superuser `optishift_app` role, and
PostgreSQL publication row lock are implemented. Verification is green on both
engines: 75 SQLite tests and 75 PostgreSQL tests, including tenant isolation,
role boundaries, privacy, rollback, restart persistence, and concurrent
publication. `pip check`, compileall, and the localhost-only database binding
check also passed. The local Phase 1 gate is complete; OCI staging remains
blocked only until region, capacity, budget, managed PostgreSQL tier, recovery,
retention, and identity choices are confirmed. Repeatable core smoke:
`backend_v2/scripts/postgres_smoke.py`. FastAPI must use `optishift_app`, never
the bootstrap database role.

## Local integration commands

Backend:

```bash
cd backend_v2
PYTHONPATH=. OPTISHIFT_AUTH_REQUIRED=true \
  OPTISHIFT_DATABASE_PATH="$PWD/data/optishift.sqlite3" \
  ../backend/venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
```

Frontend, in another terminal:

```bash
cd frontend
VITE_API_URL=http://127.0.0.1:8001 VITE_AUTH_REQUIRED=true \
  npm run dev -- --host 127.0.0.1 --port 5173
```

Verified URLs during the current session:

- `http://127.0.0.1:8001/health` — backend healthy.
- `http://localhost:5173/` — main Vite frontend.
- `http://127.0.0.1:8002/health` — isolated redesign verification backend.
- `http://localhost:5176/` — isolated redesign verification frontend; CORS permits
  this exact origin. Use `localhost` in the browser, not `127.0.0.1`.
