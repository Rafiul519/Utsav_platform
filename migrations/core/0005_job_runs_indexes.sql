-- job_runs had no index, so "latest run of each job" (Health screen) and "latest canary" (every 5 minutes)
-- read the whole table each time (millions of rows a day). These indexes make them read a handful of rows.
CREATE INDEX IF NOT EXISTS idx_job_runs_job_started ON job_runs(job, started_at);
CREATE INDEX IF NOT EXISTS idx_job_runs_job_finished ON job_runs(job, finished_at);
CREATE INDEX IF NOT EXISTS idx_job_runs_started ON job_runs(started_at);
