-- ADR-A11 (Google visibility), A13 (blog), A14 (offer), A15 (problems, redirects). 23 tables.
ALTER TABLE sites ADD COLUMN google_visible INTEGER NOT NULL DEFAULT 0 CHECK (google_visible IN (0,1));
ALTER TABLE sites ADD COLUMN google_visible_note TEXT CHECK (google_visible_note IS NULL OR length(google_visible_note) BETWEEN 10 AND 500);
ALTER TABLE sites ADD COLUMN google_visible_at TEXT;
ALTER TABLE sites ADD COLUMN google_visible_by TEXT REFERENCES staff_users(id) ON DELETE RESTRICT;
ALTER TABLE sites ADD COLUMN google_consent_on TEXT;
ALTER TABLE sites ADD COLUMN google_consent_how TEXT CHECK (google_consent_how IS NULL OR google_consent_how IN ('whatsapp','written','other'));
-- "A site in password mode cannot be set to 1" and "consent fields required when turning on"
-- are enforced in code (they depend on another column and on the clock) and tested in
-- tests/security/google-visibility.test.ts.

CREATE TABLE blog_posts (
  id TEXT PRIMARY KEY,
  lang TEXT NOT NULL CHECK (lang IN ('en','hi')),
  topic TEXT NOT NULL,
  slug TEXT NOT NULL CHECK (slug GLOB '[a-z0-9]*' AND slug NOT GLOB '*[^a-z0-9-]*'),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  excerpt TEXT NOT NULL DEFAULT '' CHECK (length(excerpt) <= 300),
  body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 60000),
  cover_image TEXT,
  seo_title TEXT CHECK (seo_title IS NULL OR length(seo_title) <= 60),
  seo_description TEXT CHECK (seo_description IS NULL OR length(seo_description) <= 160),
  author_name TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  published_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (lang, topic, slug)
);

CREATE TABLE offers (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  details TEXT NOT NULL DEFAULT '' CHECK (length(details) <= 200),
  valid_till TEXT NOT NULL,
  applies_to_kind TEXT NOT NULL CHECK (applies_to_kind IN ('all','category','template')),
  applies_to_ref TEXT,
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
  updated_by TEXT NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  updated_at TEXT NOT NULL,
  CHECK ((applies_to_kind = 'all') = (applies_to_ref IS NULL))
);
-- Only ONE active offer at a time.
CREATE UNIQUE INDEX idx_offers_one_active ON offers(active) WHERE active = 1;

CREATE TABLE problems (
  id TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL UNIQUE,
  area TEXT NOT NULL CHECK (area IN ('enquiry_form','template_page','website','order','blog','admin','other')),
  summary TEXT NOT NULL CHECK (length(summary) <= 200),
  detail TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail)),
  count INTEGER NOT NULL DEFAULT 1,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','needs_retry','fixed')),
  order_id TEXT REFERENCES orders(id) ON DELETE RESTRICT,
  fixed_by TEXT REFERENCES staff_users(id) ON DELETE RESTRICT,
  fixed_at TEXT,
  delete_after TEXT
);

CREATE TABLE redirects (
  id TEXT PRIMARY KEY,
  from_path TEXT NOT NULL UNIQUE CHECK (from_path LIKE '/%' AND from_path NOT LIKE '%?%'),
  to_path TEXT NOT NULL CHECK (to_path LIKE '/%' AND to_path NOT LIKE '//%'),
  status_code INTEGER NOT NULL DEFAULT 301 CHECK (status_code IN (301,302)),
  source_problem_id TEXT REFERENCES problems(id) ON DELETE RESTRICT,
  created_by TEXT NOT NULL REFERENCES staff_users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL
);
