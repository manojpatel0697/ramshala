-- Asking parents for WhatsApp consent on WhatsApp itself: YES / NO replies, and how often we asked.
ALTER TABLE parents ADD COLUMN consent_status text NOT NULL DEFAULT 'not_asked' CHECK (consent_status IN ('not_asked','asked','yes','no'));
ALTER TABLE parents ADD COLUMN consent_asked_at timestamptz;
ALTER TABLE parents ADD COLUMN consent_asks integer NOT NULL DEFAULT 0;
UPDATE parents p SET consent_status='yes' WHERE EXISTS (SELECT 1 FROM consents k WHERE k.parent_id=p.id AND k.revoked_at IS NULL);
