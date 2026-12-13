-- Up Migration
-- The one version whose copy new projects are born with. It only points: the document stays in workflow_versions.
CREATE TABLE default_workflow (
  only_one boolean PRIMARY KEY DEFAULT true CHECK (only_one),
  project_id uuid NOT NULL,
  number integer NOT NULL,
  FOREIGN KEY (project_id, number) REFERENCES workflow_versions (project_id, number) ON DELETE CASCADE
);
