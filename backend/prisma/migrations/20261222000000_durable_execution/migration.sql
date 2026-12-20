BEGIN;
ALTER TABLE executions
    ADD COLUMN generation INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN lease_until TIMESTAMPTZ(3),
    ADD COLUMN retry_at TIMESTAMPTZ(3),
    ADD COLUMN retry_of UUID,
    ADD COLUMN checkpoint JSONB,
    ADD COLUMN request_hash TEXT,
    ADD COLUMN revision INTEGER,
    ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 4),
    ADD COLUMN backoff_ms INTEGER NOT NULL DEFAULT 250 CHECK (backoff_ms BETWEEN 50 AND 1000);
CREATE UNIQUE INDEX executions_retry_of_key ON executions(retry_of);
CREATE UNIQUE INDEX executions_request_hash_key ON executions(request_hash);
CREATE INDEX executions_status_lease_until_idx ON executions(status, lease_until);
CREATE TABLE execution_attempts (
    id SERIAL PRIMARY KEY,
    execution_id UUID NOT NULL REFERENCES executions(id) ON DELETE CASCADE ON UPDATE CASCADE,
    generation INTEGER NOT NULL,
    node_id TEXT,
    started_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ(3),
    failure TEXT,
    delay_ms INTEGER
);
CREATE INDEX execution_attempts_execution_id_node_id_idx ON execution_attempts(execution_id, node_id);
COMMIT;
