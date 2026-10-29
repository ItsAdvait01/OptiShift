# Phase 1 — Database Readiness Gate

**Scope:** Prepare OptiShift for a PostgreSQL-backed staging environment.
**Status:** **PASSED — local PostgreSQL compatibility and security gate.** No
OCI resource, live customer database, or production data was created.

## Phase objective

Establish a tested local PostgreSQL path before touching Oracle Cloud. Phase 1
must prove that the canonical `backend_v2` application can start against an
empty PostgreSQL database, apply versioned schema migrations, execute the
existing workflows, and preserve the current workspace/security behavior.

## Decisions already confirmed

- `backend_v2` is the canonical product backend.
- PostgreSQL is the production database; MongoDB is not being introduced.
- SQLite remains for local compatibility tests and isolated browser/demo data.
- The restaurant camera pilot remains out of scope.
- No production database should be provisioned until the staging gate passes.

## Audit findings

### Database implementation

- The initial audit found seven repositories directly coupled to Python
  `sqlite3`. They now use the shared `app/data/database.py` boundary, which
  preserves SQLite behavior and supports PostgreSQL URLs.
- Repositories initialize tables at application startup with `CREATE TABLE IF
  NOT EXISTS` rather than using a versioned migration system.
- Some schema evolution is handled through SQLite-specific `PRAGMA table_info`
  checks and additive column creation.
- Configuration now supports `OPTISHIFT_DATABASE_URL`; SQLite remains the
  default when it is absent.
- SQLite remains covered by the existing tests, while the test harness can run
  isolated PostgreSQL schemas through a non-superuser application role.
- No SQLAlchemy/SQLModel boundary or Alembic tooling is installed in
  `backend_v2`; the current migration runner is intentionally small and
  PostgreSQL-specific for the first baseline.
- The application uses short transaction-scoped connections; a production
  connection-pool decision remains part of OCI deployment design.

### Security and operations preflight

- Strict auth, workspace scope, role gates, employee self-service, audit,
  privacy, retention, rollback, restart persistence, and publication behavior
  are covered on both engines.
- Audit records are not yet guaranteed to commit atomically with every business
  mutation when a route performs the business write and audit write through
  separate repository calls; this remains a production hardening item for the
  OCI staging phase.
- Production OIDC/MFA, managed secrets, private database networking, backups,
  restore drills, rate limiting, and production monitoring are not configured.
- No live credentials or OCI resources were used during this phase.

## Checks actually run

From `backend_v2/`:

```bash
PYTHONPATH=. ../backend/venv/bin/pytest -q
```

Result: **75 passed**, with one upstream Starlette/AnyIO deprecation warning.

```bash
../backend/venv/bin/python -m compileall -q app scripts
```

Result: passed.

Runtime availability check:

- Docker CLI/engine: **available**; `docker info` succeeds.
- PostgreSQL 16 container: **healthy** at `127.0.0.1:55432`.
- PostgreSQL Python driver: **installed** as `psycopg[binary]==3.3.6`.
- Dependency consistency: `pip check` passed.

## Gate result

The Docker CLI and engine are available. The local runtime is defined by
`backend_v2/docker-compose.postgres.yml`, bound only to `127.0.0.1:55432`. The
shared database boundary and initial migration are implemented. The Compose
bootstrap account is separate from `optishift_app`; the application role was
verified with superuser, role-creation, database-creation, replication, and
RLS-bypass flags all disabled.

Checks passed against a fresh PostgreSQL database:

- `schema_migrations` recorded `001_initial`.
- Strict unauthenticated workspace access returned `401`.
- Owner bootstrap and workspace access returned success.
- Employee, shift template, dated shift, staffing requirement, task, leave, and
  audit activity flows returned success.
- The complete backend suite passed with **75 SQLite tests**.
- The complete backend suite passed with **75 PostgreSQL tests** using isolated
  schemas and the non-superuser application role.
- Tenant isolation, role boundaries, employee self-service, privacy export and
  anonymization, retention, rollback, restart persistence, and strict-auth
  checks passed on PostgreSQL.
- Concurrent publication produced one version and one idempotent result; the
  PostgreSQL path now locks the current schedule row with `FOR UPDATE`.
- The database port was verified as localhost-only and disposable test
  databases were removed after each run.

The Phase 1 gate **passes**. Phase 2 may begin only after the OCI region,
managed PostgreSQL availability/tier, budget alerts, retention, RPO/RTO, and
identity-provider choices are confirmed. This phase did not provision OCI.

## Next action

For the next phase, confirm the OCI deployment inputs listed above. Keep using
`backend_v2/scripts/postgres_smoke.py` against disposable databases during
staging validation; never use the bootstrap database role from FastAPI.
