# Phase 2 — Local Staging Rehearsal

**Scope:** Rehearse the production-shaped OptiShift runtime locally without
provisioning OCI.

**Status:** **PASSED — local staging runtime, security, dual-engine, and
backup/restore gates.** OCI remains unprovisioned.

## Acceptance gate

- The API runs in a pinned Python container as a non-root user.
- PostgreSQL is bound to localhost only and the API uses the non-superuser
  application role.
- The API starts with strict authentication enabled and applies the versioned
  PostgreSQL migration before serving readiness.
- `/health` reports liveness and `/ready` proves database connectivity and
  reports applied PostgreSQL migrations.
- CORS allows only the configured frontend origin(s); no wildcard origin is
  used.
- Baseline API security headers are present.
- An HTTP smoke verifies unauthenticated rejection and authenticated workspace
  access without printing credentials or tokens.
- A SQL backup restores into a clean temporary database and verifies the schema
  migration plus workspace data.
- Existing SQLite and PostgreSQL test suites remain green.

## Gate evidence — 2026-10-29

- Docker Compose built and started the API and PostgreSQL 16 services.
- Both services reported healthy; the API was exposed only on
  `127.0.0.1:8002` and PostgreSQL only on `127.0.0.1:55433`.
- Local staging HTTP smoke passed for PostgreSQL connectivity, `001_initial`,
  readiness, strict-auth rejection, exact CORS, and security headers.
- API image/container identity was `optishift`, with a read-only root
  filesystem.
- PostgreSQL `optishift_app` had superuser, role-creation, database-creation,
  replication, and RLS-bypass privileges disabled.
- SQLite suite: **78 passed**.
- PostgreSQL suite: **78 passed** using isolated schemas and the app role.
- SQL backup restored into a temporary clean database; `001_initial` and one
  workspace row were verified.

## Runtime

The local staging compose file is `backend_v2/docker-compose.local-staging.yml`.
It provides:

- PostgreSQL 16 on `127.0.0.1:55433`;
- the API on `127.0.0.1:8002`;
- a separate persistent local staging volume;
- strict auth, exact CORS, a twelve-hour local staging session TTL;
- a read-only, non-root API container with a temporary `/tmp` filesystem.

The frontend can continue to run from the host:

```bash
cd frontend
VITE_API_URL=http://127.0.0.1:8002 \
VITE_AUTH_REQUIRED=true \
npm run dev -- --host 127.0.0.1 --port 5176
```

## Start the stack

Run from `backend_v2/` with URL-safe passwords held only in the shell or a
private ignored `.env` file:

```bash
export POSTGRES_BOOTSTRAP_PASSWORD='use-a-local-password'
export POSTGRES_APP_PASSWORD='use-another-local-password'
export POSTGRES_MIGRATION_PASSWORD='use-a-third-local-password'
export OPTISHIFT_CORS_ORIGINS='http://localhost:5176'

docker compose -f docker-compose.local-staging.yml up --build -d
```

The app role is used by FastAPI. The migration role is used only by the
one-shot `migrate` service. The bootstrap role is reserved for local database
administration and backup/restore checks. Do not use the bootstrap or
migration role in the API's `OPTISHIFT_DATABASE_URL`.

## Run the gates

```bash
PYTHONPATH=. ../backend/venv/bin/python scripts/local_staging_smoke.py
```

The first smoke run bootstraps a disposable local owner account. Later runs
against the same volume should provide the existing credentials privately:

```bash
OPTISHIFT_STAGING_OWNER_EMAIL='owner@example.invalid' \
OPTISHIFT_STAGING_OWNER_PASSWORD='private-local-password' \
PYTHONPATH=. ../backend/venv/bin/python scripts/local_staging_smoke.py
```

Create and verify a SQL backup. The output path is ignored by Git when placed
under `.local-staging/`:

```bash
chmod +x scripts/postgres_backup_restore.sh
scripts/postgres_backup_restore.sh .local-staging/optishift-staging.sql
```

Verify the role boundary:

```bash
OPTISHIFT_DATABASE_ADMIN_URL="postgresql://optishift_admin:...@127.0.0.1:55433/optishift_staging" \
PYTHONPATH=. ../backend/venv/bin/python scripts/postgres_privilege_check.py
```

Rehearse a SQLite-to-PostgreSQL migration in dry-run mode. The apply mode is
reserved for a clean disposable PostgreSQL target:

```bash
PYTHONPATH=. ../backend/venv/bin/python scripts/sqlite_to_postgres.py \
  data/optishift.sqlite3 \
  --target-url 'postgresql://optishift_app:...@127.0.0.1:55433/optishift_staging'
```

Stop the stack while preserving its data volume:

```bash
docker compose -f docker-compose.local-staging.yml down
```

Remove the disposable local staging database only when intentionally resetting
the rehearsal:

```bash
docker compose -f docker-compose.local-staging.yml down -v
```

## Boundary after this phase

This phase does not provision OCI, select a managed PostgreSQL tier, add OIDC or
MFA, claim production readiness, or introduce notifications. The local
bootstrap identity remains a rehearsal identity. Production still requires a
separate migration role, managed secrets, TLS, provider backups/PITR, rate
limiting, external security testing, and confirmed region/cost/recovery inputs.
