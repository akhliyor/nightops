-- NightOps v3.0.3 — Web Performance pass: covering indexes for every hot tenant-scoped query.
-- (Creates are idempotent; existing indexes from 0001–0004 are re-declared with IF NOT EXISTS so
--  the list in this migration is the complete, auditable index set.)

-- Tenant scope (company_id, building_slug) — every API read filters on this pair.
CREATE INDEX IF NOT EXISTS idx_jobs_company_building ON jobs(company_id, building_slug);
CREATE INDEX IF NOT EXISTS idx_shifts_company_building ON shifts(company_id, building_slug, created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_company_building ON sessions(company_id, building_slug);
CREATE INDEX IF NOT EXISTS idx_vehicles_company_building ON vehicles(company_id, building_slug);
CREATE INDEX IF NOT EXISTS idx_messages_company_building ON messages(company_id, building_slug, created_at);
CREATE INDEX IF NOT EXISTS idx_photos_company_building ON job_photos(company_id, building_slug, uploaded_at);
CREATE INDEX IF NOT EXISTS idx_ai_messages_company_building ON ai_messages(company_id, building_slug, session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_company_buildings_scope ON company_buildings(company_id, building_slug);

-- Hot lookups called out by the N+1 / index audit.
CREATE INDEX IF NOT EXISTS idx_jobs_shift_status ON jobs(shift_id, status);
CREATE INDEX IF NOT EXISTS idx_vehicles_company_plate ON vehicles(company_id, plate_key);
CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id);
