-- Owner-defined classes and sections (e.g. "Class 6" + section "B" → label "Class 6 B", or "NEET 2027" with no section).
-- Batches, students, fee plans and notices refer to a class by its label.
CREATE TABLE classes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  name       text NOT NULL,
  section    text NOT NULL DEFAULT '',
  board      text NOT NULL DEFAULT '',
  label      text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (centre_id, label)
);
INSERT INTO classes(centre_id, name, label)
SELECT DISTINCT centre_id, cls, cls FROM (
  SELECT centre_id, cls FROM batches UNION SELECT centre_id, cls FROM students UNION SELECT centre_id, cls FROM fee_plans
) x ON CONFLICT DO NOTHING;
