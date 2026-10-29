# OptiShift Security, Customer Access, and Privacy Plan

**Status:** SQLite build/test foundation implemented in slices. Production database,
deployment, managed backups, and external identity-provider integration remain
final hardening/deployment work.

## Goal

OptiShift must support a company workspace with users, invitations, and clear
roles while ensuring that every authenticated request is scoped to a workspace.
Employee availability and leave data must have explicit visibility, export,
retention, and anonymization behavior.

## Current product decision

During the building/testing phase:

- SQLite remains the persistence layer.
- Local accounts and opaque bearer sessions are used to exercise the access
  boundary without committing to a production identity provider.
- `backend_v2` remains the only product backend.
- Strict authentication is configuration-controlled while the existing frontend
  login flow is being connected. Compatibility mode is local-development-only
  and must not be used for a public deployment.
- Production PostgreSQL, deployment, migrations, managed backups, and restore
  drills are deferred to the final hardening/deployment phase.

## Tenant model

```text
Company / organization
    └── Workspace / location
          ├── memberships
          ├── employees
          ├── shifts and requirements
          ├── leave requests
          └── schedules and audit events
```

An employee record does not automatically imply a login account. A user may be
linked to an employee later for self-service, but managers can schedule people
who do not have an OptiShift login.

The SQLite build/test implementation now supports an optional one-to-one link
between an active employee-role membership and an employee record. The link is
workspace-scoped, owner/manager controlled, and removable without deleting the
employee or account.

## Roles

### Owner

- Manage workspace profile.
- Invite, remove, and change member roles.
- Read/export workspace data.
- Manage privacy and retention settings.

### Manager

- Manage employees, availability, shifts, requirements, tasks, and rules.
- Generate, review, approve, and re-optimize schedules.
- Review leave impact and make leave decisions.
- Cannot manage owners or organization-level access by default.

### Employee

- View their own schedule.
- Submit or view their own leave.
- Manage their own availability when self-service is enabled.
- Cannot read pay, other employees' leave reasons, rules, or optimizer controls.

## Request authorization boundary

```text
Bearer session token
        ↓
Authenticated user
        ↓
Active workspace membership
        ↓
Role permission check
        ↓
Workspace-scoped service/repository
```

The client must never choose an arbitrary workspace ID for authorization. The
workspace comes from the authenticated membership. Repository instances must
not be mutated per request; request context is immutable and concurrency-safe.
For users with multiple memberships, the optional `X-OptiShift-Workspace`
header selects a membership and is rejected when the user is not a member.

## Local SQLite identity slice

The current build/test slice adds:

- `users`
- `workspace_memberships`
- `sessions`
- `invitations`

It provides:

- first-run owner bootstrap,
- login/logout,
- current-user lookup,
- active-membership discovery with workspace display metadata,
- authenticated workspace creation with owner membership,
- one-time expiring invitations,
- invitation acceptance,
- member listing,
- role-aware context resolution,
- workspace scoping for existing repositories.

Authenticated workspace creation accepts only workspace profile fields. The
server generates the workspace and membership IDs, makes the caller an active
owner, and provisions scheduling-rule defaults, retention defaults, and a
`workspace.created` audit event in one SQLite transaction. It does not copy
employees, schedules, leave, tasks, invitations, or demo data from another
workspace. Workspace deletion and tombstones remain separately guarded work.

Passwords are hashed with a standard-library password derivation function and
sessions store only a hash of the opaque bearer token. Invitation tokens are
also stored hashed and are single-use.

The frontend supports the same local flow when `VITE_AUTH_REQUIRED=true`:
first-run owner bootstrap, login, bearer-token API calls, current-user
validation, authenticated workspace selection, and logout. Membership discovery
does not trust a stale workspace header from a previous browser user; the
selected workspace is revalidated before workspace-scoped requests continue.
Compatibility mode remains available for local UI work until strict
authentication is configured.

The current employee role is intentionally denied broad manager-facing APIs.
Employee self-service now requires and checks the explicit user-to-employee
link. A linked employee can access only their own employee profile,
availability, schedule assignments, and leave workflow. The frontend uses a
separate self-service portal for employee-role accounts.

Employee schedule self-service reads the current published schedule snapshot,
not the manager's latest unreviewed generated draft. Publication versions are
workspace-scoped, immutable, auditable, and retained as historical records.

## Privacy and audit slice

The current SQLite compliance slice adds:

- append-only `audit_events`,
- `GET /api/v1/activity`,
- workspace export with `Cache-Control: no-store`,
- employee anonymization separate from soft deactivation,
- retention policy and dry-run purge.

Guarded workspace deletion/tombstone behavior remains a follow-up safety slice.

Audit metadata must not contain leave reasons, employee names, passwords,
session tokens, invitation tokens, or complete schedule snapshots.

Anonymization must account for serialized historical schedule and comparison
snapshots; changing only the live employee row is insufficient.

## Data visibility

| Data | Owner | Manager | Employee |
|---|---:|---:|---:|
| Employee names and roles | Yes | Yes | Limited workspace |
| Availability | Yes | Yes | Own by default |
| Hourly pay | Yes | Configurable | No |
| Leave dates/status | Yes | Yes | Own |
| Leave reason | Restricted | Restricted/configurable | Own |
| Schedule assignments | Yes | Yes | Own |
| Full workspace export | Yes | No by default | No |

These rules are product defaults, not a legal-compliance claim. Retention
periods and jurisdiction-specific obligations must be confirmed before a
production launch.

## Deferred production phase

The final hardening/deployment phase will cover:

1. PostgreSQL or another managed production database.
2. Versioned schema migrations.
3. Transaction and concurrency review.
4. Managed encrypted backups and point-in-time recovery.
5. Automated restore into a clean staging database.
6. Documented RPO/RTO and recovery evidence.
7. External OIDC identity provider or equivalent production auth.
8. Production secrets, rate limiting, monitoring, and alerting.

## Acceptance gates

The access foundation is not complete until tests prove:

- unauthenticated requests are rejected in strict mode,
- users cannot read or mutate another workspace,
- role permissions return the correct `401`/`403` behavior,
- invitation tokens expire and cannot be replayed,
- membership changes take effect immediately,
- audit events identify the authenticated actor,
- exports exclude demo data,
- anonymization removes personal data from live and serialized history,
- retention dry-run is non-destructive and purge is idempotent,
- deleted workspaces are not silently recreated.
