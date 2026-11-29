-- Cooperative cancellation for active durable jobs.
-- Active tools finish their current bounded operation; no new task wave starts after the next checkpoint.
ALTER TABLE agent_jobs ADD COLUMN cancel_requested_at INTEGER;
