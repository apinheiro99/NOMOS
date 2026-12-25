-- Up Migration
-- The time of each wake message, in minutes. 0 sends a move at once; a waiting card is never said again in less than 1.
ALTER TABLE notification_settings
  ADD COLUMN text_wait integer NOT NULL DEFAULT 1 CHECK (text_wait BETWEEN 0 AND 1440),
  ADD COLUMN assigned_every integer NOT NULL DEFAULT 1 CHECK (assigned_every BETWEEN 1 AND 1440);

-- Down Migration
ALTER TABLE notification_settings DROP COLUMN text_wait, DROP COLUMN assigned_every;
