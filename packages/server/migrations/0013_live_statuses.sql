-- Up Migration
-- NOMOS no longer keeps the statuses of the Connector: they are read from it each time. The column stays, with a default, so the previous version still runs after a rollback; a later release drops it.
ALTER TABLE connector_bindings ALTER COLUMN statuses SET DEFAULT '[]';
