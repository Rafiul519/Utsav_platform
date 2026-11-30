-- intake_db, 4 tables. The only database the public Intake Worker can reach.
-- Source: System and Database Design 4.5.
PRAGMA foreign_keys = ON;

CREATE TABLE enquiries (
  id TEXT PRIMARY KEY,
  ref_code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  template_slug TEXT NOT NULL,
  message TEXT,
  consent_version TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  dedup_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','imported','dismissed')),
  imported_order_ref TEXT
);
CREATE INDEX idx_enquiries_status ON enquiries(status, created_at);
CREATE INDEX idx_enquiries_phone_template ON enquiries(phone_e164, template_slug, created_at);

CREATE TABLE approval_tokens (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  order_id TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  token_id TEXT NOT NULL REFERENCES approval_tokens(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('approve','changes')),
  note TEXT CHECK (note IS NULL OR length(note) <= 500),
  at TEXT NOT NULL,
  imported_at TEXT
);
CREATE INDEX idx_approvals_token ON approvals(token_id);

CREATE TABLE client_errors (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  template_ref TEXT NOT NULL DEFAULT '',
  snapshot_id TEXT NOT NULL DEFAULT '',
  page_type TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  ua_family TEXT NOT NULL DEFAULT ''
);
