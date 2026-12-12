-- Up Migration
-- The Connector account an agent acts with. The password is encrypted with NOMOS_SECRET_KEY, which is not in the database.
CREATE TABLE agent_logins (
  agent_id uuid PRIMARY KEY REFERENCES agent_tokens (id) ON DELETE CASCADE,
  username text NOT NULL,
  secret bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
