-- Up Migration
-- The inbox of NOMOS: a small pointer to a workflow event that already happened, addressed by (project, actor). Delivery state is not work state.
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  project_id uuid NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('transition')),
  item_kind text NOT NULL CHECK (item_kind IN ('task')),
  item_ref integer NOT NULL,
  from_actor text NOT NULL,
  to_actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX notifications_unread ON notifications (project_id, to_actor, id) WHERE read_at IS NULL;

-- A credential that only lists the notifications of its agent. It cannot call MCP, so it cannot move anything.
CREATE TABLE notifier_tokens (
  agent_id uuid PRIMARY KEY REFERENCES agent_tokens (id) ON DELETE CASCADE,
  digest bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
