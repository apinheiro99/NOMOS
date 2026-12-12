-- Up Migration
-- The login typed in Config, one row per Connector. It holds a password: it stays in this database and its backups, and no answer of the server carries it.
CREATE TABLE connector_settings (
  connector text PRIMARY KEY,
  login jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
