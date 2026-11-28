-- ZERO AGENT v1.9.1 durable jobs with bounded retries and fenced leases.
CREATE TABLE IF NOT EXISTS agent_jobs (
  id TEXT PRIMARY KEY,
  goal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  result_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  lease_until INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  claim_token TEXT,
  last_error TEXT,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_agent_jobs_status_created ON agent_jobs(status, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_agent_jobs_lease ON agent_jobs(status, lease_until);
