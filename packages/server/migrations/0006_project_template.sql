-- Up Migration
-- What a new project is born with: statuses, colors, transitions and actors. One row for the whole installation.
CREATE TABLE project_template (
  one boolean PRIMARY KEY DEFAULT true CHECK (one),
  revision integer NOT NULL DEFAULT 1,
  template jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
