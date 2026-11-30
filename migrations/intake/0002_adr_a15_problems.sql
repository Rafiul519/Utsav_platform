-- ADR-A15: short-lived problem reports (5th intake table). Folded into core_db.problems every 5 minutes.
CREATE TABLE problem_reports (
  id TEXT PRIMARY KEY,
  received_at TEXT NOT NULL,
  area TEXT NOT NULL CHECK (area IN ('enquiry_form','template_page','website','order','blog','admin','other')),
  code TEXT NOT NULL,
  path TEXT NOT NULL CHECK (path LIKE '/%' AND path NOT LIKE '%?%'),
  status_code INTEGER,
  browser_family TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_problem_reports_received ON problem_reports(received_at);
