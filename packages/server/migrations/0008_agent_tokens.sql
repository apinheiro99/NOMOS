-- Up Migration
-- One MCP token per agent. Only its digest is stored: the token itself is shown once, when it is created.
CREATE TABLE agent_tokens (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  name text NOT NULL,
  digest bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX agent_tokens_name ON agent_tokens (lower(name));
