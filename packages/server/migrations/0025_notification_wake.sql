-- Up Migration
-- A pointer keeps the facts of its move as they were, so a wake can say what moved and nobody asks the Connector later.
ALTER TABLE notifications
  ADD COLUMN project_name text,
  ADD COLUMN item_title text,
  ADD COLUMN from_state text,
  ADD COLUMN to_state text,
  ADD COLUMN moved_by text;

-- Which of the two texts an agent reads is a fact of the agent, never read from its name. Agents that existed before are classified once, here.
ALTER TABLE agent_tokens ADD COLUMN wake_kind text NOT NULL DEFAULT 'claude' CHECK (wake_kind IN ('claude', 'gpt'));
UPDATE agent_tokens SET wake_kind = 'gpt' WHERE name ~* 'gpt';

-- The two wake texts, one row for the whole of NOMOS. The variables are filled in by the server when a pointer is read.
CREATE TABLE notification_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  claude_text text NOT NULL,
  gpt_text text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO notification_settings (claude_text, gpt_text) VALUES
  ('NOMOS: {card} {title} of project {project} moved from {from} to {to} by {by}. Read your notifications in NOMOS before acting, and mark them read.',
   'NOMOS: {card} {title} of project {project} moved from {from} to {to} by {by}. Read your notifications in NOMOS before acting, and mark them read.');

-- One row per wake a client says it sent. Ids, names and times only: never the text that was sent.
CREATE TABLE wake_log (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  attempt_id uuid NOT NULL UNIQUE,
  notification_id uuid REFERENCES notifications (id) ON DELETE SET NULL,
  project_id uuid NOT NULL,
  project_name text,
  agent text NOT NULL,
  item_ref integer NOT NULL,
  from_state text,
  to_state text,
  result text NOT NULL CHECK (result IN ('sent', 'failed')),
  woke_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wake_log_recent ON wake_log (woke_at DESC);
