-- NightOps v1 schema (Cloudflare D1 / SQLite)
CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_ko TEXT,
  preset_key TEXT,
  is_preset INTEGER DEFAULT 0,
  plan TEXT DEFAULT 'pilot',
  settings_json TEXT DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS buildings (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE,
  name TEXT NOT NULL,
  name_ko TEXT,
  address TEXT,
  region TEXT,
  underground_levels TEXT,
  total_spaces INTEGER,
  area_residential INTEGER,
  area_commercial INTEGER,
  source TEXT DEFAULT 'catalog',
  is_catalog INTEGER DEFAULT 0,
  created_by_company_id TEXT,
  floors_json TEXT NOT NULL,
  floor_alias_json TEXT,
  floor_order_json TEXT,
  wash_window TEXT,
  access_notes TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS company_buildings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  is_active INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE(company_id, building_slug)
);

CREATE TABLE IF NOT EXISTS invite_codes (
  code TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  role TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  role TEXT NOT NULL,
  name TEXT,
  lang TEXT DEFAULT 'en',
  demo INTEGER DEFAULT 0,
  last_seen_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS shifts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  date TEXT,
  starts_at INTEGER,
  ends_at INTEGER,
  status TEXT DEFAULT 'dispatched',
  raw_dispatch_text TEXT,
  floor_order_json TEXT,
  shift_message TEXT,
  created_at INTEGER,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  floor_code TEXT,
  pillar_code TEXT,
  plate TEXT,
  plate_key TEXT,
  model_text TEXT,
  tags_json TEXT DEFAULT '[]',
  note_original TEXT,
  note_translated_json TEXT DEFAULT '{}',
  assigned_worker_id TEXT,
  assigned_name TEXT,
  route_order INTEGER,
  route_section TEXT,
  walk_seconds_est INTEGER,
  status TEXT DEFAULT 'queued',
  source TEXT,
  raw_line TEXT,
  needs_review INTEGER DEFAULT 0,
  confidence REAL,
  started_at INTEGER,
  done_at INTEGER,
  duration_sec INTEGER,
  skip_reason TEXT,
  issue_note TEXT,
  manager_reply TEXT,
  photo_count INTEGER DEFAULT 0,
  client_uuid TEXT UNIQUE,
  created_at INTEGER,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_jobs_shift_order ON jobs(shift_id, route_order);
CREATE INDEX IF NOT EXISTS idx_jobs_shift_status ON jobs(shift_id, status);

CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  plate_key TEXT NOT NULL,
  plate_display TEXT,
  model TEXT,
  color TEXT,
  size_class TEXT,
  notes TEXT DEFAULT '',
  scratch_notes_json TEXT DEFAULT '[]',
  last_floor_code TEXT,
  last_pillar_code TEXT,
  last_washed_at INTEGER,
  seen_count INTEGER DEFAULT 0,
  client_uuid TEXT,
  created_at INTEGER,
  updated_at INTEGER,
  UNIQUE(company_id, building_slug, plate_key)
);

CREATE TABLE IF NOT EXISTS vehicle_notes (
  id TEXT PRIMARY KEY,
  vehicle_id TEXT NOT NULL,
  company_id TEXT,
  building_slug TEXT,
  kind TEXT DEFAULT 'note',
  text TEXT,
  created_at INTEGER
);

CREATE TABLE IF NOT EXISTS job_photos (
  id TEXT PRIMARY KEY,
  job_id TEXT,
  shift_id TEXT,
  company_id TEXT,
  building_slug TEXT,
  kind TEXT,
  r2_key TEXT,
  content_type TEXT,
  bytes INTEGER,
  taken_at INTEGER,
  uploaded_at INTEGER,
  client_uuid TEXT UNIQUE,
  uploaded_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_photos_job ON job_photos(job_id);
CREATE INDEX IF NOT EXISTS idx_photos_shift ON job_photos(shift_id);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  shift_id TEXT,
  company_id TEXT,
  building_slug TEXT,
  job_id TEXT,
  from_role TEXT,
  from_name TEXT,
  original_text TEXT,
  original_lang TEXT,
  translations_json TEXT DEFAULT '{}',
  kind TEXT DEFAULT 'chat',
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_messages_shift ON messages(shift_id, created_at);

CREATE TABLE IF NOT EXISTS translations_cache (
  source_hash TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  source_text TEXT,
  target_text TEXT,
  engine TEXT,
  created_at INTEGER,
  PRIMARY KEY (source_hash, target_lang)
);

CREATE TABLE IF NOT EXISTS op_log (
  client_uuid TEXT PRIMARY KEY,
  session_id TEXT,
  entity TEXT,
  received_at INTEGER,
  status TEXT DEFAULT 'ok'
);
