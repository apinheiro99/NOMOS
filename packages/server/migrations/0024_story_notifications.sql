-- Up Migration
-- A Story that NOMOS promotes leaves a pointer too.
ALTER TABLE notifications DROP CONSTRAINT notifications_item_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_item_kind_check CHECK (item_kind IN ('task', 'story'));
