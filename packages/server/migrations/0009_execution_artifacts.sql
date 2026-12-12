-- Up Migration
-- The artifact a move wrote: the reference only ({ id, modelId, name, round }). The text lives in the Connector, never here.
ALTER TABLE transition_executions ADD COLUMN artifact jsonb;
