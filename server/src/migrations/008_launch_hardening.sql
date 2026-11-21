-- Trial clock starts when WhatsApp is connected; summer pause; alert queue + daily marks message; parent language.
ALTER TABLE centres ADD COLUMN wa_connected_on date;
UPDATE centres SET wa_connected_on = created_at::date WHERE wa_phone_number_id IS NOT NULL;
ALTER TABLE centres DROP CONSTRAINT IF EXISTS centres_sub_status_check;
ALTER TABLE centres ADD CONSTRAINT centres_sub_status_check CHECK (sub_status IN ('trial','active','expired','cancelled','paused'));
-- Meta's daily cap on parents a number can message first (250 until business verification, then 2,000+).
ALTER TABLE centres ADD COLUMN wa_daily_limit integer NOT NULL DEFAULT 250;
-- Marks go out once a day (7 pm) in one message per parent; absence alerts stay instant.
ALTER TABLE centres ADD COLUMN marks_daily boolean NOT NULL DEFAULT true;
-- Queued alerts (over Meta's daily cap, or waiting for the evening message) keep what is needed to send them later.
ALTER TABLE messages ADD COLUMN alert_kind text;
ALTER TABLE messages ADD COLUMN alert_params jsonb;
ALTER TABLE messages ADD COLUMN send_after timestamptz;
ALTER TABLE messages ADD COLUMN via text;              -- template | window (free reply window)
CREATE INDEX messages_queued ON messages(send_after) WHERE status = 'queued';
