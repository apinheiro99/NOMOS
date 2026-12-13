-- Up Migration
-- The journal of applying the template to an existing Connector project: PENDING is stored before the first write, so an interruption is known afterwards.
-- The intent is what the dry run planned; the Connector is reread on every run, so it is evidence only, never replayed.
CREATE TABLE template_applications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED', 'UNCERTAIN')),
  actor text NOT NULL,
  intent jsonb NOT NULL,
  result jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX template_applications_open ON template_applications (project_id) WHERE status = 'PENDING';
