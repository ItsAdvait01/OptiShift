CREATE TABLE IF NOT EXISTS temporary_scheduling_directives (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    source_text TEXT NOT NULL,
    directive_type TEXT NOT NULL CHECK(directive_type IN (
        'allow_overtime', 'max_hours_per_day',
        'minimum_rest_hours', 'max_shifts_per_day'
    )),
    value_json TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    summary TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('active', 'revoked')),
    created_at TEXT NOT NULL,
    created_by_user_id TEXT,
    created_by_name TEXT NOT NULL,
    revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_directives_workspace_scope
    ON temporary_scheduling_directives(workspace_id, status, start_date, end_date, created_at);
