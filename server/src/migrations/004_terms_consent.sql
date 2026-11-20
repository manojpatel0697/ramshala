-- Record when the centre owner accepted the Terms and Privacy Policy (DPDP / contract evidence).
ALTER TABLE users ADD COLUMN terms_accepted_at timestamptz;
