-- core_db, first 16 tables. Admin Worker only.
-- Source: System and Database Design 4.1 to 4.4. Conventions: TEXT ids, UTC text times,
-- flags 0/1 with CHECK, money in whole rupees, ON DELETE RESTRICT, NOT NULL unless stated.
PRAGMA foreign_keys = ON;

CREATE TABLE staff_users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','operator','viewer')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at TEXT NOT NULL,
  created_by TEXT REFERENCES staff_users(id) ON DELETE RESTRICT,
  last_seen_at TEXT
);

CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) <= 80),
  phone_e164 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  erased_at TEXT
);

CREATE TABLE templates (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','retired'))
);

CREATE TABLE template_versions (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE RESTRICT,
  version TEXT NOT NULL,
  manifest TEXT NOT NULL CHECK (json_valid(manifest)),
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('released','deprecated')),
  released_at TEXT NOT NULL,
  UNIQUE (template_id, version)
);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  ref_code TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  source TEXT NOT NULL CHECK (source IN ('web_form','whatsapp','phone')),
  source_ref TEXT UNIQUE,
  template_version_id TEXT NOT NULL REFERENCES template_versions(id) ON DELETE RESTRICT,
  lang TEXT NOT NULL CHECK (lang IN ('en','hi')),
  status TEXT NOT NULL CHECK (status IN
    ('new','collecting','building','in_preview','approved','live','withdrawn','expired','cancelled','erased')),
  status_changed_at TEXT NOT NULL,
  revision_open INTEGER NOT NULL DEFAULT 0 CHECK (revision_open IN (0,1)),
  data TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(data)),
  lifetime_days INTEGER NOT NULL CHECK (lifetime_days BETWEEN 1 AND 3650),
  access_mode TEXT NOT NULL DEFAULT 'link' CHECK (access_mode IN ('link','password')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','part','paid','refunded')),
  internal_note TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  erased_at TEXT
);

CREATE TABLE order_status_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  from_status TEXT CHECK (from_status IS NULL OR from_status IN
    ('new','collecting','building','in_preview','approved','live','withdrawn','expired','cancelled','erased')),
  to_status TEXT NOT NULL CHECK (to_status IN
    ('new','collecting','building','in_preview','approved','live','withdrawn','expired','cancelled','erased')),
  at TEXT NOT NULL,
  staff_id TEXT REFERENCES staff_users(id) ON DELETE RESTRICT,
  note TEXT CHECK (note IS NULL OR length(note) <= 500)
);

CREATE TABLE media (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  field_key TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending','quarantined','processing','ready','rejected','deleted')),
  reject_reason TEXT,
  master_key TEXT,
  display_key TEXT,
  thumb_key TEXT,
  width INTEGER,
  height INTEGER,
  bytes_master INTEGER,
  alt_text TEXT,
  sha256 TEXT,
  created_by TEXT NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE snapshots (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('preview','live')),
  template_version_id TEXT NOT NULL REFERENCES template_versions(id) ON DELETE RESTRICT,
  content_hash TEXT NOT NULL,
  files TEXT NOT NULL CHECK (json_valid(files)),
  created_by TEXT NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE site_addresses (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('preview','live')),
  slug TEXT NOT NULL UNIQUE CHECK (length(slug) = 16),
  state TEXT NOT NULL CHECK (state IN ('active','withdrawn','revoked','expired','deleted')),
  snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE RESTRICT,
  expires_at TEXT,
  pointer_seq INTEGER NOT NULL DEFAULT 0,
  pointer_etag TEXT,
  created_at TEXT NOT NULL,
  state_changed_at TEXT NOT NULL
);

CREATE TABLE sites (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE RESTRICT,
  access_mode TEXT NOT NULL CHECK (access_mode IN ('link','password')),
  auth_version INTEGER NOT NULL DEFAULT 0,
  password_set_at TEXT,
  pw_hash TEXT CHECK (pw_hash IS NULL OR json_valid(pw_hash)),
  expires_at TEXT NOT NULL,
  current_address_id TEXT REFERENCES site_addresses(id) ON DELETE RESTRICT,
  publish_state TEXT NOT NULL DEFAULT 'idle' CHECK (publish_state IN ('idle','publishing','failed')),
  publish_started_at TEXT,
  publish_error TEXT,
  renewals INTEGER NOT NULL DEFAULT 0,
  unpaid_publish_reason TEXT CHECK (unpaid_publish_reason IS NULL OR length(unpaid_publish_reason) >= 10),
  unpaid_publish_by TEXT REFERENCES staff_users(id) ON DELETE RESTRICT,
  CHECK ((unpaid_publish_reason IS NULL) = (unpaid_publish_by IS NULL))
);

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  snapshot_id TEXT NOT NULL REFERENCES snapshots(id) ON DELETE RESTRICT,
  content_hash TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('link','staff_recorded')),
  decision TEXT NOT NULL CHECK (decision IN ('approved','changes_requested')),
  note TEXT,
  recorded_by TEXT REFERENCES staff_users(id) ON DELETE RESTRICT,
  intake_approval_id TEXT UNIQUE,
  at TEXT NOT NULL,
  CHECK (method <> 'staff_recorded' OR (note IS NOT NULL AND length(note) > 0))
);

CREATE TABLE consents (
  id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('enquiry','order','customer')),
  subject_id TEXT NOT NULL,
  text_version TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('web_form','whatsapp_note','phone_note')),
  evidence_note TEXT,
  given_at TEXT NOT NULL
);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  staff_id TEXT REFERENCES staff_users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail)),
  request_id TEXT NOT NULL
);

CREATE TABLE idempotency_keys (
  scope TEXT NOT NULL,
  key TEXT NOT NULL,
  result TEXT NOT NULL CHECK (json_valid(result)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (scope, key)
);

CREATE TABLE counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE job_runs (
  id TEXT PRIMARY KEY,
  job TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running','ok','failed')),
  summary TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(summary))
);

-- Indexes (Design 4.6, Decision)
CREATE INDEX idx_orders_status ON orders(status, status_changed_at);
CREATE INDEX idx_orders_customer ON orders(customer_id);
CREATE INDEX idx_customers_phone ON customers(phone_e164);
CREATE INDEX idx_media_order ON media(order_id, position);
CREATE INDEX idx_site_addresses_order ON site_addresses(order_id, kind);
CREATE INDEX idx_site_addresses_state ON site_addresses(state, expires_at);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id, at);

-- Append-only guards: history and audit rows can never be changed or removed.
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
