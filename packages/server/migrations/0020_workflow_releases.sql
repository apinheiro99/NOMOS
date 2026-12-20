-- Up Migration
-- A published version never changes. 'published' is one that was never in force; its number X.Y.Z is its release.
ALTER TABLE workflow_versions ADD COLUMN release text;
ALTER TABLE workflow_versions DROP CONSTRAINT workflow_versions_status_check;
ALTER TABLE workflow_versions ADD CONSTRAINT workflow_versions_status_check CHECK (status IN ('draft', 'published', 'active', 'archived'));
-- What was in force is history: numbered 1.0.0, 1.1.0... in the order it was made.
UPDATE workflow_versions v SET release = '1.' || n.minor || '.0'
  FROM (SELECT project_id, number, row_number() OVER (PARTITION BY project_id ORDER BY number) - 1 AS minor FROM workflow_versions WHERE status <> 'draft') n
  WHERE v.project_id = n.project_id AND v.number = n.number;
CREATE UNIQUE INDEX one_release_per_project ON workflow_versions (project_id, release);
