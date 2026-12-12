-- Up Migration
-- An uncertain event knows its journal row, so a person can settle it from Audit. Older events have neither, and cannot be settled.
ALTER TABLE audit_events ADD COLUMN execution_id bigint REFERENCES transition_executions (id) ON DELETE CASCADE, ADD COLUMN resolution jsonb;
