-- Up Migration
-- The password of the Connector login, encrypted with NOMOS_SECRET_KEY like the login of an agent. The server moves a password still in login here when it starts.
ALTER TABLE connector_settings ADD COLUMN secret bytea;
