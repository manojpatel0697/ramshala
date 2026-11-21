-- WhatsApp alerts to parents (notices, absence, marks, fee reminders) and paid add-ons.
ALTER TABLE centres ADD COLUMN alert_absent boolean NOT NULL DEFAULT true;
ALTER TABLE centres ADD COLUMN alert_marks  boolean NOT NULL DEFAULT true;
ALTER TABLE centres ADD COLUMN wa_waba_id   text;
-- Add-ons bought on top of the plan, e.g. {"students":50,"parent_ai":500,"alerts":1000,"branches":1}
ALTER TABLE centres ADD COLUMN addons jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE notices ADD COLUMN sent integer NOT NULL DEFAULT 0;
ALTER TABLE fee_dues ADD COLUMN reminded_at date;
CREATE INDEX messages_window ON messages(centre_id, phone, created_at DESC) WHERE direction = 'in';
