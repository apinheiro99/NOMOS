-- Up Migration
-- The journal also tells which kind of item moved: a Task and a Story of the same project can have the same number.
ALTER TABLE transition_executions ADD COLUMN item_type text NOT NULL DEFAULT 'task' CHECK (item_type IN ('task', 'story'));
