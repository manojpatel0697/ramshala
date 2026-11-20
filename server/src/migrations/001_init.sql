-- Ramshala core schema. Every business table carries centre_id; the API scopes every query by it.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE centres (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text NOT NULL,
  city             text NOT NULL DEFAULT '',
  address          text NOT NULL DEFAULT '',
  phone            text NOT NULL DEFAULT '',
  plan             text NOT NULL DEFAULT 'growth' CHECK (plan IN ('starter','plus','growth','pro')),
  sub_status       text NOT NULL DEFAULT 'trial' CHECK (sub_status IN ('trial','active','expired','cancelled')),
  trial_started_at date NOT NULL DEFAULT CURRENT_DATE,
  paid_until       date,
  receipt_prefix   text NOT NULL DEFAULT 'RS',
  receipt_seq      integer NOT NULL DEFAULT 0,
  logo_key         text,
  wa_phone_number_id text UNIQUE,
  wa_token_enc     text,
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id     uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  name          text NOT NULL,
  phone         text NOT NULL,              -- 10 digits, no spaces
  role          text NOT NULL CHECK (role IN ('owner','teacher')),
  password_hash text NOT NULL,
  must_change_password boolean NOT NULL DEFAULT false,
  active        boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_phone_active ON users(phone) WHERE active;
CREATE INDEX users_centre ON users(centre_id);

CREATE TABLE sessions (
  token_hash  text PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  user_agent  text NOT NULL DEFAULT ''
);
CREATE INDEX sessions_user ON sessions(user_id);

CREATE TABLE batches (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  cls        text NOT NULL,
  subject    text NOT NULL,
  teacher_id uuid REFERENCES users(id) ON DELETE SET NULL,
  days       smallint[] NOT NULL DEFAULT '{}',
  time_text  text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (centre_id, cls, subject)
);

CREATE TABLE students (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  cls        text NOT NULL,
  roll_no    integer NOT NULL DEFAULT 0,
  name       text NOT NULL,
  dob        date,
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active','left')),
  joined     date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX students_centre_cls ON students(centre_id, cls);

CREATE TABLE parents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id   uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  name        text NOT NULL,
  whatsapp_no text NOT NULL,                -- 10 digits, no spaces
  language    text NOT NULL DEFAULT 'en',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (centre_id, whatsapp_no)
);

CREATE TABLE student_parents (
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  parent_id  uuid NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
  relation   text NOT NULL DEFAULT 'Parent',
  PRIMARY KEY (student_id, parent_id)
);

CREATE TABLE consents (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  parent_id  uuid NOT NULL REFERENCES parents(id) ON DELETE CASCADE,
  channel    text NOT NULL DEFAULT 'whatsapp',
  granted_at date NOT NULL DEFAULT CURRENT_DATE,
  revoked_at date
);
CREATE INDEX consents_parent ON consents(parent_id);

CREATE TABLE attendance (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  batch_id   uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  date       date NOT NULL,
  status     char(1) NOT NULL CHECK (status IN ('P','A')),
  source     text NOT NULL DEFAULT 'tap',
  marked_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (student_id, batch_id, date)
);
CREATE INDEX attendance_centre_date ON attendance(centre_id, date);

CREATE TABLE exams (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  batch_id   uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  name       text NOT NULL,
  subject    text NOT NULL,
  max_marks  numeric(6,1) NOT NULL CHECK (max_marks > 0),
  date       date NOT NULL
);
CREATE INDEX exams_batch ON exams(batch_id);

CREATE TABLE marks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id    uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  exam_id      uuid NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  student_id   uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  score        numeric(6,1) NOT NULL CHECK (score >= 0),
  source       text NOT NULL DEFAULT 'tap',
  confirmed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (exam_id, student_id)
);

CREATE TABLE fee_plans (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  cls       text NOT NULL,
  name      text NOT NULL,
  amount    integer NOT NULL CHECK (amount > 0),
  cycle     text NOT NULL DEFAULT 'monthly',
  UNIQUE (centre_id, cls)
);

CREATE TABLE fee_dues (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  plan_id    uuid REFERENCES fee_plans(id) ON DELETE SET NULL,
  period     text NOT NULL,                -- e.g. 'Nov 2026'
  due_date   date NOT NULL,
  amount     integer NOT NULL CHECK (amount >= 0),
  UNIQUE (student_id, period)
);
CREATE INDEX fee_dues_centre ON fee_dues(centre_id, due_date);

CREATE TABLE payments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id   uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  due_id      uuid NOT NULL REFERENCES fee_dues(id) ON DELETE CASCADE,
  amount      integer NOT NULL CHECK (amount > 0),
  method      text NOT NULL DEFAULT 'Cash',
  txn_ref     text NOT NULL DEFAULT '',
  paid_at     date NOT NULL DEFAULT CURRENT_DATE,
  receipt_no  text NOT NULL,
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (centre_id, receipt_no)
);

CREATE TABLE leads (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id     uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  name          text NOT NULL,
  whatsapp_no   text NOT NULL DEFAULT '',
  course        text NOT NULL DEFAULT '—',
  stage         text NOT NULL DEFAULT 'New' CHECK (stage IN ('New','Demo booked','Follow-up','Joined')),
  next_followup date,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX leads_centre ON leads(centre_id);

CREATE TABLE messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id     uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  parent_id     uuid REFERENCES parents(id) ON DELETE CASCADE,
  lead_id       uuid REFERENCES leads(id) ON DELETE CASCADE,
  phone         text NOT NULL DEFAULT '',
  direction     text NOT NULL CHECK (direction IN ('in','out')),
  template      text NOT NULL DEFAULT '',  -- ai_reply | menu_reply | owner_reply
  status        text NOT NULL DEFAULT 'sent',
  text          text NOT NULL,
  trace         jsonb,
  handover      boolean NOT NULL DEFAULT false,
  resolved      boolean NOT NULL DEFAULT false,
  wa_message_id text UNIQUE,
  simulated     boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX messages_centre_time ON messages(centre_id, created_at DESC);

CREATE TABLE notices (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  title      text NOT NULL,
  text       text NOT NULL,
  target     text NOT NULL DEFAULT 'all',
  date       date NOT NULL DEFAULT CURRENT_DATE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE knowledge_docs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id   uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  title       text NOT NULL,
  text        text NOT NULL,
  file_key    text,
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE knowledge_chunks (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  doc_id    uuid NOT NULL REFERENCES knowledge_docs(id) ON DELETE CASCADE,
  idx       integer NOT NULL,
  text      text NOT NULL,
  embedding vector(384) NOT NULL
);
CREATE INDEX knowledge_chunks_centre ON knowledge_chunks(centre_id);
CREATE INDEX knowledge_chunks_hnsw ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE uploads (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id  uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  kind       text NOT NULL,               -- voice | photo | knowledge | logo
  file_key   text NOT NULL DEFAULT '',
  text       text NOT NULL DEFAULT '',
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ai_usage (
  centre_id uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  month     text NOT NULL,                -- 'YYYY-MM'
  kind      text NOT NULL,                -- owner_ai | parent_ai | ocr
  count     integer NOT NULL DEFAULT 0,
  PRIMARY KEY (centre_id, month, kind)
);

CREATE TABLE audit_log (
  id        bigserial PRIMARY KEY,
  centre_id uuid NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  user_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  actor     text NOT NULL DEFAULT '',     -- 'system' for automatic events
  entity    text NOT NULL DEFAULT '',
  text      text NOT NULL,
  at        timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX audit_centre_at ON audit_log(centre_id, at DESC);
