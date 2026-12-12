-- Up Migration
-- Outside the document, which never changes once active: a name can change at any time.
ALTER TABLE workflow_versions ADD COLUMN name text;
-- Highest number ever deleted: a number is never used twice.
ALTER TABLE projects ADD COLUMN last_deleted_version integer NOT NULL DEFAULT 0;
-- A draft can be deleted even when another version started from it.
ALTER TABLE workflow_versions DROP CONSTRAINT workflow_versions_project_id_based_on_fkey;
ALTER TABLE workflow_versions ADD CONSTRAINT workflow_versions_project_id_based_on_fkey
  FOREIGN KEY (project_id, based_on) REFERENCES workflow_versions (project_id, number) ON DELETE SET NULL (based_on);
