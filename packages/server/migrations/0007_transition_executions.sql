-- Up Migration
-- The journal of writes in the Connector: PENDING is stored before the write, so a crash in the middle is known afterwards.
CREATE TABLE transition_executions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED', 'UNCERTAIN')),
  workflow_version integer NOT NULL,
  actor text NOT NULL,
  item_ref integer NOT NULL,
  -- What the item was when NOMOS decided. The Connector refuses the write if its version moved on.
  item_version integer NOT NULL,
  from_state text NOT NULL,
  to_state text NOT NULL,
  to_status text NOT NULL,
  answer jsonb NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (project_id, idempotency_key)
);
CREATE INDEX transition_executions_open ON transition_executions (project_id) WHERE status IN ('PENDING', 'UNCERTAIN');
