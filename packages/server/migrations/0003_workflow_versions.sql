-- Up Migration
CREATE TABLE workflow_versions (
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  number integer NOT NULL CHECK (number > 0),
  status text NOT NULL CHECK (status IN ('draft', 'active', 'archived')),
  -- Changes on every save: a save names the revision it read, so nobody overwrites what they have not seen.
  revision integer NOT NULL DEFAULT 1,
  based_on integer,
  author text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  document jsonb NOT NULL,
  PRIMARY KEY (project_id, number),
  FOREIGN KEY (project_id, based_on) REFERENCES workflow_versions (project_id, number)
);
CREATE UNIQUE INDEX one_active_version ON workflow_versions (project_id) WHERE status = 'active';
