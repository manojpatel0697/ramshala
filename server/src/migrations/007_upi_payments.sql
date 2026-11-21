-- Parents pay fees by UPI straight to the centre's own UPI ID; the owner confirms each payment.
ALTER TABLE centres ADD COLUMN upi_id text;
ALTER TABLE centres ADD COLUMN upi_name text;
ALTER TABLE fee_dues ADD COLUMN pay_token text UNIQUE;
CREATE TABLE payment_claims (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  parent_id  uuid REFERENCES parents(id) ON DELETE CASCADE,
  due_id     uuid REFERENCES fee_dues(id) ON DELETE SET NULL,
  amount     integer,
  ref        text NOT NULL DEFAULT '',          -- 12-digit UPI reference (UTR) if found
  source     text NOT NULL,                     -- screenshot | pay_page | message
  file_key   text NOT NULL DEFAULT '',
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  payment_id uuid REFERENCES payments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_claims_open ON payment_claims(centre_id) WHERE status = 'pending';
