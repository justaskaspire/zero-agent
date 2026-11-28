-- ZERO AGENT v1.9.2+ job checkpointing and bounded retry metadata.
ALTER TABLE agent_jobs ADD COLUMN attempt_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_jobs ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 3;
ALTER TABLE agent_jobs ADD COLUMN claim_token TEXT;
ALTER TABLE agent_jobs ADD COLUMN last_error TEXT;
ALTER TABLE agent_jobs ADD COLUMN completed_at INTEGER;
ALTER TABLE agent_jobs ADD COLUMN checkpoint_json TEXT;
ALTER TABLE agent_approvals ADD COLUMN job_id TEXT;
