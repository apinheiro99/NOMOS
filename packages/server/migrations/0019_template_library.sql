-- Up Migration
-- The template library. A row of template_versions is never updated or deleted.
CREATE TABLE template_versions (
  id text NOT NULL,
  version text NOT NULL,
  type text NOT NULL CHECK (type IN ('artifact', 'description')),
  name text NOT NULL,
  body text NOT NULL,
  field_rules jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, version)
);
-- A setting of the template, not of one of its versions.
CREATE TABLE template_rounds (
  id text PRIMARY KEY,
  starts_round boolean NOT NULL
);
CREATE TABLE card_templates (
  item_type text PRIMARY KEY CHECK (item_type IN ('epic', 'story', 'task', 'issue')),
  template_id text
);
