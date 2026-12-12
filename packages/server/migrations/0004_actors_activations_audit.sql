-- Up Migration
CREATE TABLE actor_directories (
  project_id uuid PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1,
  directory jsonb NOT NULL
);

CREATE TABLE workflow_activations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id uuid NOT NULL,
  version integer NOT NULL,
  idempotency_key text NOT NULL,
  document_sha256 text NOT NULL,
  activated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, idempotency_key),
  FOREIGN KEY (project_id, version) REFERENCES workflow_versions (project_id, number) ON DELETE CASCADE
);

-- Only inserted, never changed: who, when, what, under which version and with which result.
CREATE TABLE audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL,
  type text NOT NULL CHECK (type IN ('transition', 'activation', 'configuration')),
  result text NOT NULL CHECK (result IN ('allow', 'deny', 'uncertain')),
  summary text NOT NULL,
  workflow_version integer,
  request_id text NOT NULL,
  steps jsonb NOT NULL
);
CREATE INDEX audit_events_newest ON audit_events (project_id, id DESC);
