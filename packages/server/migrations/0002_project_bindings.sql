-- Up Migration
-- The same key always answers with the same project, so a repeated request never creates a second one.
ALTER TABLE projects ADD COLUMN idempotency_key text UNIQUE;

-- One project of the Connector belongs to at most one NOMOS project. `statuses` is what the last import read, never the authority.
CREATE TABLE connector_bindings (
  project_id uuid PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  connector text NOT NULL,
  connector_project text NOT NULL,
  statuses jsonb NOT NULL,
  -- How the first workflow draft starts: with a State per imported status, or blank.
  start text NOT NULL CHECK (start IN ('import', 'blank')),
  imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connector, connector_project)
);
