-- Up Migration
-- Migrations only expand the schema: the previous release must keep working on it, because a rollback changes the image and never the schema.
CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
