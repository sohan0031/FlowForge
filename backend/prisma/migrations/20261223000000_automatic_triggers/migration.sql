BEGIN;
CREATE TABLE automations (
    workflow_id UUID PRIMARY KEY REFERENCES workflows(id) ON DELETE CASCADE ON UPDATE CASCADE,
    version INTEGER NOT NULL DEFAULT 1,
    hook_salt TEXT,
    expression TEXT,
    zone TEXT,
    next_at TIMESTAMPTZ(3),
    CHECK ((expression IS NULL) = (zone IS NULL)),
    CHECK (next_at IS NULL OR expression IS NOT NULL)
);
CREATE INDEX automations_next_at_workflow_id_idx ON automations(next_at, workflow_id);
ALTER TABLE executions
    ADD COLUMN origin TEXT NOT NULL DEFAULT 'MANUAL' CHECK (origin IN ('MANUAL','WEBHOOK','SCHEDULED')),
    ADD COLUMN scheduled_at TIMESTAMPTZ(3),
    ADD CONSTRAINT execution_occurrence CHECK ((origin = 'SCHEDULED') = (scheduled_at IS NOT NULL));
COMMIT;
