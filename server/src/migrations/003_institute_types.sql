-- Works for every kind of institute: school tuition, competitive coaching, computer/IT training,
-- languages & spoken English, music/dance/arts, and others.
ALTER TABLE centres ADD COLUMN kind text NOT NULL DEFAULT 'tuition'
  CHECK (kind IN ('tuition','coaching','computer','language','arts','other'));

-- Fee types: monthly, quarterly, one-time course fee, or a course fee split into monthly instalments.
ALTER TABLE fee_plans DROP CONSTRAINT IF EXISTS fee_plans_cycle_check;
UPDATE fee_plans SET cycle = 'monthly' WHERE cycle NOT IN ('monthly','quarterly','one_time','installments');
ALTER TABLE fee_plans ADD CONSTRAINT fee_plans_cycle_check CHECK (cycle IN ('monthly','quarterly','one_time','installments'));
ALTER TABLE fee_plans ADD COLUMN installments smallint NOT NULL DEFAULT 1 CHECK (installments BETWEEN 1 AND 24);
ALTER TABLE fee_dues ADD COLUMN note text NOT NULL DEFAULT '';

-- Adult learners (computer, language, arts…) can be their own WhatsApp contact; courses can be completed.
ALTER TABLE students DROP CONSTRAINT IF EXISTS students_status_check;
ALTER TABLE students ADD CONSTRAINT students_status_check CHECK (status IN ('active','left','completed'));
ALTER TABLE students ADD COLUMN completed_on date;
