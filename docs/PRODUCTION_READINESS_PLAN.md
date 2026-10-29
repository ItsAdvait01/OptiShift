# OptiShift Production Readiness Plan

**Status:** Planning only. No production infrastructure or database changes have
been made. The restaurant camera pilot is explicitly deferred.

## Current position

The core product is built on `backend_v2` and uses SQLite for local development
and testing. The current implementation already has workspace scoping, owner /
manager / employee roles, local authentication, hashed sessions and invitation
tokens, employee self-service boundaries, audit events, export, anonymization,
retention controls, schedule publication, and automated test coverage.

The next phase is **OptiShift production setup**, not the restaurant camera
pilot:

1. Move persistence from local SQLite to a managed relational database.
2. Replace local-only identity with production authentication.
3. Harden deployment, secrets, network, logging, and operations.
4. Perform application, infrastructure, privacy, and recovery audits.
5. Add the notification/delivery system when its product contract is approved.

The camera-based “OptiShift Restaurant Signals” idea is parked. It will not be
added to the current navigation, data model, deployment, or pilot scope until
the core OptiShift product is deployed and stable. If revisited, it must start
as a separate, opt-in experiment with a real restaurant and a narrow event.

This plan is not a compliance certification or legal opinion. Data residency,
retention periods, employee privacy notices, and regulatory obligations must be
confirmed for the countries and customers that will use OptiShift.

## Database recommendation

### Local and test environments

Keep **SQLite** for:

- developer setup,
- frontend/backend automated tests,
- isolated demo and browser smoke databases,
- small offline experiments.

SQLite is useful here because it is simple, deterministic, and already covered
by the test suite. It should not be the production multi-user database.

### Production

Use **managed PostgreSQL 16 or newer** as the production database. PostgreSQL is
the right type of database because OptiShift has:

- relational workspace, membership, role, and employee data;
- foreign keys and uniqueness requirements for links and invitations;
- schedule runs, immutable publication versions, and historical snapshots;
- leave, task, staffing, and audit relationships;
- transactions needed for workspace provisioning, publication, decisions, and
  audit records;
- concurrent managers and employees working in the same workspace.

Do not introduce MongoDB or another document database for the primary product
store. JSON/JSONB columns can hold optimizer snapshots and flexible metadata
inside PostgreSQL while core entities remain relational.

The hosting vendor is still an open decision. Any of AWS RDS, Google Cloud SQL,
Azure Database for PostgreSQL, Supabase, Neon, or another reputable managed
PostgreSQL provider can satisfy the first production architecture. Choose based
on region/data residency, private networking, backup/PITR support, operational
access, cost, and team familiarity rather than changing the application model.

### Required database setup

- Separate databases or isolated instances for development, staging, and
  production; never use production data for tests.
- TLS-encrypted connections with certificate verification.
- Encryption at rest and provider-managed key controls initially; customer
  managed keys only if a customer or regulation requires them.
- Separate least-privilege roles:
  - application runtime role: normal reads/writes, no schema changes;
  - migration role: schema changes only during deployment;
  - read-only operational/reporting role, if needed;
  - provider backup role managed by the platform.
- Connection pooling and a bounded connection limit.
- Versioned migrations. Alembic or an equivalent migration tool should become
  the schema authority before the SQLite-to-PostgreSQL cutover.
- Explicit indexes and constraints for workspace IDs, memberships, sessions,
  invitations, published schedules, leave state, and audit time ranges.
- Transaction/concurrency tests for workspace creation, membership changes,
  schedule publication, leave decisions, retention purge, and audit writes.
- A documented SQLite export/import or one-time migration script with row
  counts, checksums where useful, and a dry-run mode.

## Production application setup

### Authentication and sessions

The current local PBKDF2 account/bootstrap flow is a build/test identity layer,
not the preferred public production identity system. For production:

- use an OIDC/OAuth provider with verified email and account lifecycle;
- support MFA through the identity provider for owners and managers;
- keep the application role and employee-link authorization in OptiShift;
- use short-lived access tokens or secure server-side sessions;
- rotate/revoke sessions after password, role, employee-link, and membership
  changes;
- apply login and invitation rate limits;
- never log passwords, tokens, invitation links, or authorization headers;
- disable owner bootstrap and compatibility mode in production;
- make strict authentication mandatory, not configuration-optional.

If browser sessions use cookies, add SameSite, Secure, HttpOnly, and CSRF
protection. If bearer headers remain the client contract, protect token storage,
enforce TLS, use short lifetimes, and keep CORS exact and allowlisted.

### Deployment topology

Recommended small production topology:

```text
Browser
  -> HTTPS frontend/CDN or static host
  -> HTTPS API reverse proxy / load balancer
  -> FastAPI application container(s)
  -> Managed PostgreSQL
  -> Optional notification worker/provider
```

Required setup:

- containerized backend with pinned dependencies and a non-root runtime;
- frontend production build served from a CDN/static host;
- HTTPS everywhere and HSTS after verification;
- production CORS containing only the real frontend origin(s);
- secrets stored in a managed secret store, never in Git or images;
- environment-specific configuration validation at startup;
- health/readiness checks and graceful shutdown;
- structured redacted logs with request IDs;
- error monitoring and alerts without personal leave details;
- dependency and container image updates on a defined schedule;
- separate staging environment for migrations and restore drills.

## Security audit scope

The first audit should be an internal threat-model and control review. A
qualified external penetration test should follow before handling real customer
data or making security claims.

### 1. Identity and access audit

- unauthenticated requests return 401 in production;
- employee accounts cannot call manager/owner routes;
- owner/manager permissions match the documented matrix;
- workspace selection cannot cross tenant boundaries;
- invitation tokens expire, are single-use, and are not exposed in logs;
- membership revocation and role changes take effect immediately;
- MFA is required for privileged roles;
- sessions expire, revoke, and rotate correctly;
- login, invitation, and password recovery endpoints are rate-limited.

### 2. Tenant-isolation audit

- every repository query is workspace-scoped;
- object IDs from another workspace return 404/403 consistently without data
  leakage;
- exports, schedules, publication history, leave impact, tasks, and audit feeds
  are tenant-scoped;
- employee self-service derives the employee from the account link, never from a
  client-selected employee ID;
- add automated cross-workspace attack tests for every route family.

### 3. API and application audit

- Validate payloads, IDs, dates, time zones, currencies, file sizes, pagination,
  and query limits at the boundary.
- Review OWASP API Security Top 10 and OWASP ASVS controls.
- Check mass assignment, IDOR/BOLA, injection, SSRF, unsafe redirects, error
  disclosure, CORS, HTTP methods, and rate limits.
- Confirm no frontend code calculates authoritative scheduling or eligibility
  decisions.
- Check CSV export escaping to prevent spreadsheet formula injection.
- Add security headers: CSP, HSTS, frame protection, content type protection,
  and an appropriate referrer policy.

### 4. Data, privacy, and audit review

- classify employee pay, availability, leave reasons, and audit metadata;
- confirm owner/manager/employee visibility rules with product/legal owners;
- verify leave reasons are not exposed in activity, logs, exports, or alerts
  beyond the approved audience;
- make audit writes atomic with the business mutation or use a durable outbox;
- allowlist audit metadata and redact sensitive values;
- record actor, workspace, action, resource, request ID, timestamp, and result;
- audit exports, anonymization, retention changes/purges, membership changes,
  publication, leave decisions, and authentication/security events;
- implement guarded workspace deletion/tombstones so IDs cannot be silently
  recreated or confused with old data;
- document retention and deletion behavior per customer/jurisdiction.

### 5. Supply-chain and code audit

Run in CI and before release:

- secret scanning;
- dependency vulnerability scanning for Python and Node;
- static analysis/type checking/linting;
- container image scanning;
- lockfile and license review;
- migration review;
- API fuzz/property tests for authorization and validation boundaries.

Recommended tools can be selected later; examples include `pip-audit`, npm
audit/OSV scanning, Semgrep or CodeQL, Gitleaks, Trivy, and OWASP ZAP. Tool
choice should not be finalized until the deployment platform is selected.

### 6. Backup and recovery audit

- encrypted automated backups and point-in-time recovery;
- documented retention, RPO, and RTO targets;
- restore into a clean staging database on a schedule;
- verify row counts, constraints, workspace isolation, and application startup
  after restore;
- test a migration rollback or forward-recovery procedure;
- keep backup access separate from application access;
- record restore evidence and unresolved recovery gaps.

Suggested initial targets for discussion, not final commitments: **RPO 15
minutes** and **RTO 1 hour** for production workspace data.

## Notification setup still to build

Notifications should remain provider-neutral at the application boundary:

```text
Domain event -> notification/outbox record -> worker -> provider adapter
                                      -> delivery attempt/history
```

Start with an outbox and delivery-history contract for events such as invitation
created, leave submitted/decided, schedule published, and schedule changed.
Store status, provider-neutral message type, attempts, timestamps, and safe
failure information. Do not store raw provider secrets or sensitive leave text
in the event payload. Add email first if it is the first required channel;
WhatsApp/SMS can be separate adapters after consent, templates, and provider
requirements are confirmed.

## Recommended implementation order for the current OptiShift setup

1. Threat model and production data/region/retention decisions.
2. Select managed PostgreSQL vendor and create isolated staging.
3. Add migrations and PostgreSQL-compatible repository/database boundary.
4. Migrate a sanitized local dataset and run parity/integration tests.
5. Add production OIDC/MFA, session policy, rate limiting, and disable local
   bootstrap/compatibility mode.
6. Containerize/deploy staging with TLS, secrets, CORS, logging, monitoring, and
   alerts.
7. Add encrypted backups, PITR, restore automation, and recovery evidence.
8. Run the internal security/privacy audit and fix findings.
9. Run an external penetration test before production customer data.
10. Build the notification outbox/worker/provider contract.
11. Complete production launch review and document residual risk.

The restaurant camera pilot is outside this sequence. Do not begin camera/NVR
connectors, computer vision, camera credentials, event schemas, or restaurant
pilot infrastructure during this phase.

## Launch gate

Do not call the app production-ready until all of the following are evidenced:

- PostgreSQL migrations run successfully in a clean staging environment;
- strict production authentication and MFA work for privileged accounts;
- cross-workspace and role-boundary security tests pass;
- secrets, TLS, CORS, headers, rate limits, and redacted logs are verified;
- backup restore has been completed successfully;
- audit events are complete, atomic/durable, and privacy-reviewed;
- monitoring and incident contacts are configured;
- external security testing findings are remediated or explicitly accepted;
- notification behavior, consent, delivery history, and failure handling are
  documented if notifications are enabled at launch.
