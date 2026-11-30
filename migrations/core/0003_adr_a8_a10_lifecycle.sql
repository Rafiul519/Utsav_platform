-- ADR-A8 (flexible pricing), ADR-A9 (extensions/renewals), ADR-A10 (permanent deletion). 19 tables.
CREATE TABLE price_presets (
  id TEXT PRIMARY KEY,
  template_id TEXT REFERENCES templates(id) ON DELETE RESTRICT,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 60),
  duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 3650),
  price_amount_inr INTEGER NOT NULL CHECK (price_amount_inr >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','retired')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE site_extensions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('extension','renewal_after_expiry')),
  days_added INTEGER NOT NULL CHECK (days_added >= 1),
  old_expires_at TEXT NOT NULL,
  new_expires_at TEXT NOT NULL,
  reason_code TEXT NOT NULL CHECK (reason_code IN ('paid_renewal','goodwill','correction')),
  price_amount_inr INTEGER CHECK (price_amount_inr IS NULL OR price_amount_inr >= 0),
  note TEXT,
  staff_id TEXT NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  at TEXT NOT NULL,
  CHECK (reason_code = 'paid_renewal' OR price_amount_inr IS NULL),
  -- A note is required for goodwill, correction and every renewal after expiry (Design 4.7).
  CHECK (note IS NOT NULL AND length(note) > 0 OR (reason_code = 'paid_renewal' AND kind = 'extension'))
);

CREATE TABLE erasure_log (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  ref_code TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('scheduled','requested')),
  due_at TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running','done','failed')),
  steps TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(steps)),
  verified_at TEXT,
  requested_by TEXT REFERENCES staff_users(id) ON DELETE RESTRICT
);

ALTER TABLE orders ADD COLUMN price_preset_id TEXT REFERENCES price_presets(id) ON DELETE RESTRICT;
ALTER TABLE orders ADD COLUMN erase_due_at TEXT;
CREATE INDEX idx_orders_erase_due ON orders(erase_due_at);
CREATE INDEX idx_sites_expires ON sites(expires_at);
