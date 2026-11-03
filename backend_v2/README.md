# OptiShift Backend v2 (greenfield)

This package is the clean-slate backend implementation. It does not import code from `backend/`; that directory remains untouched during the rebuild and parity work.

## Phase status

B01 through B06 — Foundation, workspace domain, optimizer, schedule lifecycle, baseline, demo, and leave workflows are complete. B07 frontend contract integration is in progress, with `backend_v2` now serving as the canonical product backend. The legacy `backend/` path is not part of the product flow. The new API currently provides:

- FastAPI app factory and environment-backed settings
- SQLite workspace profile persistence
- `GET /health`
- `GET` and `PATCH /api/v1/workspace`
- Employee, shift-template, dated-shift, staffing-requirement, task, and rule APIs
- `POST /api/v1/optimize` using workspace-owned inputs and an explicit date window
- `GET /api/v1/schedule` for the persisted current schedule and stale-input flag
- `POST|GET /api/v1/comparison` for deterministic comparisons tied to current
  schedules
- `GET /api/v1/demo`, `POST /api/v1/demo/run`, `GET /api/v1/demo/comparison`,
  and `POST /api/v1/demo/reset` for the isolated sample scenario
- `GET|POST /api/v1/leave`, leave detail/impact, approve/reject, and
  `POST /api/v1/reoptimize` for approved-leave-aware schedule updates
- Local CORS origins for the frontend on ports 5176 and 5173
- SQLite local accounts, bearer sessions, owner/manager/employee memberships,
  one-time invitations, active-membership discovery with workspace metadata,
  authenticated workspace selection, authenticated workspace creation with
  per-workspace defaults, and role-aware request context. Set
  `OPTISHIFT_AUTH_REQUIRED=true` for strict API authentication during local
  testing; compatibility mode is only for the current UI transition.
- Workspace activity, privacy export, employee anonymization, and retention
  dry-run/purge endpoints backed by SQLite.

The B03 optimizer is available as a typed Python module at `app.optimizer.optimize`. B04 persists all run outcomes and input snapshots, makes only validated optimal results current, and retains schedules across restarts. B05 computes actual baseline comparisons and keeps demo fixture/state separate from the workspace. B06 persists leave decisions and re-optimizes with approved leave while preserving the last valid schedule on failure. B07 currently wires the frontend Team, Settings, complete Schedule demand management, Tasks, stale-schedule state, schedule publication/versioning, strict local authentication, employee self-service, member management, workspace selection, and workspace creation to this API; notifications, calendar presentation, export, and production identity remain future work.

## Run locally

```bash
cd backend_v2
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
```

The default SQLite file is `backend_v2/data/optishift.sqlite3`. Set `OPTISHIFT_DATABASE_PATH` to change it. For the strict local integration run, use `OPTISHIFT_AUTH_REQUIRED=true` and set the frontend's `VITE_API_URL=http://localhost:8001` and `VITE_AUTH_REQUIRED=true`.

Configuration variables:

- `OPTISHIFT_DATABASE_PATH`
- `OPTISHIFT_CORS_ORIGINS` (comma-separated origins)
- `OPTISHIFT_DEFAULT_WORKSPACE_NAME`
- `OPTISHIFT_DEFAULT_WORKSPACE_LOCATION`
- `OPTISHIFT_DEFAULT_WORKSPACE_TIMEZONE`
- `OPTISHIFT_DEFAULT_WORKSPACE_CURRENCY`
- `OPTISHIFT_AUTH_REQUIRED`
- `OPTISHIFT_SESSION_TTL_HOURS`

The Schedule page includes the first Scheduling Co-pilot intake slice. Manager
instructions such as `No overtime this week` are interpreted into a transparent
temporary rule proposal. The proposal must be reviewed and confirmed before it
is persisted; confirmed directives are applied to matching schedule windows,
audited, and captured in the generated schedule snapshot. The Co-pilot does not
publish schedules or alter permanent workspace rules.

It also previews pasted CSV/TSV workforce data with common employee, role, pay,
skills, and availability columns. Rows and validation warnings are shown before
the manager confirms the import. Image/OCR ingestion is not part of this slice.

## Local staging rehearsal

Phase 2 can be rehearsed without OCI using
`docker-compose.local-staging.yml`. It runs PostgreSQL 16 on `127.0.0.1:55433`
and a non-root strict-auth API container on `127.0.0.1:8002`. Keep the
bootstrap and application passwords in the shell or a private ignored `.env`
file:

```bash
export POSTGRES_BOOTSTRAP_PASSWORD='local-bootstrap-password'
export POSTGRES_APP_PASSWORD='local-app-password'
export POSTGRES_MIGRATION_PASSWORD='local-migration-password'
docker compose -f docker-compose.local-staging.yml up --build -d
PYTHONPATH=. ../backend/venv/bin/python scripts/local_staging_smoke.py
```

The API uses the application role. The one-shot `migrate` service uses the
migration role. The bootstrap role is reserved for database administration and
`scripts/postgres_backup_restore.sh`.

See `../docs/PHASE_2_LOCAL_STAGING.md` for the frontend command, exact CORS
configuration, restore drill, and teardown commands.

## Run tests

```bash
cd backend_v2
.venv/bin/python -m pytest
```
