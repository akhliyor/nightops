-- NightOps v3 polish — per-worker order & message isolation inside a team
-- (jobs already carry assigned_worker_id = worker session id; messages need the sender session
--  so a worker's own replies are visible to them + managers but never to another worker,
--  and manager direct messages (to_session_id) never leak into another worker's HUD).

ALTER TABLE messages ADD COLUMN from_session_id TEXT;
CREATE INDEX IF NOT EXISTS idx_messages_from ON messages(shift_id, from_session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_jobs_assigned ON jobs(shift_id, assigned_worker_id);
