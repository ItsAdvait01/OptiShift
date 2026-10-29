CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
    location TEXT NOT NULL CHECK(length(location) <= 160),
    timezone TEXT NOT NULL CHECK(length(timezone) BETWEEN 1 AND 80),
    currency TEXT NOT NULL CHECK(length(currency) = 3),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active', 'disabled')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspace_memberships (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('owner', 'manager', 'employee')),
    status TEXT NOT NULL CHECK(status IN ('active', 'revoked')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invitations (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('manager', 'employee')),
    invited_by_user_id TEXT NOT NULL REFERENCES users(id),
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    accepted_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS employees (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    skills_json TEXT NOT NULL,
    hourly_pay REAL NOT NULL CHECK(hourly_pay >= 0),
    max_weekly_hours REAL NOT NULL CHECK(max_weekly_hours > 0 AND max_weekly_hours <= 168),
    availability_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active', 'inactive'))
);

CREATE TABLE IF NOT EXISTS shift_templates (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    required_role TEXT,
    min_employees INTEGER NOT NULL CHECK(min_employees >= 0),
    required_skills_json TEXT NOT NULL,
    active INTEGER NOT NULL CHECK(active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS dated_shifts (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    template_id TEXT REFERENCES shift_templates(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    shift_date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    required_role TEXT
);

CREATE TABLE IF NOT EXISTS staffing_requirements (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    shift_id TEXT NOT NULL UNIQUE REFERENCES dated_shifts(id) ON DELETE CASCADE,
    min_employees INTEGER NOT NULL CHECK(min_employees >= 0),
    required_skills_json TEXT NOT NULL,
    minimum_roles_json TEXT NOT NULL DEFAULT '{}',
    minimum_skills_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    task_date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    employee_id TEXT REFERENCES employees(id) ON DELETE SET NULL,
    required_skills_json TEXT NOT NULL,
    criticality TEXT NOT NULL CHECK(criticality IN ('critical', 'high', 'medium', 'low')),
    priority INTEGER NOT NULL CHECK(priority BETWEEN 1 AND 5),
    replacement_allowed INTEGER NOT NULL CHECK(replacement_allowed IN (0, 1))
);

CREATE TABLE IF NOT EXISTS scheduling_rules (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    default_max_weekly_hours REAL NOT NULL,
    max_hours_per_day REAL NOT NULL,
    minimum_rest_hours REAL NOT NULL,
    max_shifts_per_day INTEGER NOT NULL,
    allow_overtime INTEGER NOT NULL,
    rotate_weekends INTEGER NOT NULL,
    honor_preferences INTEGER NOT NULL,
    weights_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    occurred_at TEXT NOT NULL,
    actor_type TEXT NOT NULL,
    actor_id TEXT,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    request_id TEXT,
    metadata_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS retention_policies (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    audit_event_days INTEGER NOT NULL CHECK(audit_event_days > 0),
    schedule_run_days INTEGER NOT NULL CHECK(schedule_run_days > 0),
    leave_request_days INTEGER NOT NULL CHECK(leave_request_days > 0),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedule_runs (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    generated_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('optimal', 'infeasible', 'error')),
    input_hash TEXT NOT NULL,
    input_snapshot_json TEXT NOT NULL,
    outcome_json TEXT NOT NULL,
    schedule_json TEXT
);

CREATE TABLE IF NOT EXISTS current_schedules (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    run_id TEXT NOT NULL REFERENCES schedule_runs(id)
);

CREATE TABLE IF NOT EXISTS schedule_versions (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL CHECK(version_number > 0),
    schedule_run_id TEXT NOT NULL REFERENCES schedule_runs(id),
    published_at TEXT NOT NULL,
    published_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    published_by_name TEXT NOT NULL,
    UNIQUE(workspace_id, version_number),
    UNIQUE(workspace_id, schedule_run_id)
);

CREATE TABLE IF NOT EXISTS current_published_schedules (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    version_id TEXT NOT NULL REFERENCES schedule_versions(id)
);

CREATE TABLE IF NOT EXISTS leave_requests (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    period TEXT NOT NULL CHECK(period IN ('full_day', 'morning', 'evening')),
    category TEXT NOT NULL CHECK(category IN ('personal', 'sick', 'vacation', 'family', 'education', 'other')),
    reason TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'rejected')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    decision_note TEXT,
    submitted_by_user_id TEXT,
    submitted_by_name TEXT,
    submitted_by_role TEXT
);

CREATE TABLE IF NOT EXISTS comparisons (
    scope TEXT PRIMARY KEY CHECK(scope IN ('workspace', 'demo')),
    owner_id TEXT NOT NULL,
    schedule_id TEXT NOT NULL,
    comparison_json TEXT NOT NULL,
    generated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memberships_user ON workspace_memberships(user_id, status);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash, revoked_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_invitations_email ON invitations(workspace_id, email, accepted_at, expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_workspace_time ON audit_events(workspace_id, occurred_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_leave_workspace_dates ON leave_requests(workspace_id, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_schedule_versions_workspace ON schedule_versions(workspace_id, version_number DESC);
