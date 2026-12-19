-- NightOps v3 — unified single-account identity linking, attendance & payroll,
-- referral bonus slots, AI chat memory, 30-day rotation reporting.

-- One users row can own many provider identities (Google + KakaoTalk + Telegram).
CREATE TABLE IF NOT EXISTS user_identities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,              -- 'google' | 'kakao' | 'telegram'
  provider_user_id TEXT NOT NULL,
  email TEXT,
  display_name TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(provider, provider_user_id)
);
CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id);
CREATE INDEX IF NOT EXISTS idx_user_identities_email ON user_identities(email);

-- Short-lived nonces used when an already signed-in user links another provider
-- into the same account (instead of creating a new account / logging them out).
CREATE TABLE IF NOT EXISTS identity_link_codes (
  nonce TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Telegram 1-tap sign-in codes can also be used to LINK Telegram to an existing user.
ALTER TABLE telegram_login_codes ADD COLUMN link_user_id TEXT;

-- 5 free worker slots + up to +3 bonus slots unlocked by sharing the referral link.
ALTER TABLE companies ADD COLUMN referral_bonus_slots INTEGER DEFAULT 0;

-- Daily attendance / sick-day tracking for salary deductions.
CREATE TABLE IF NOT EXISTS worker_attendance (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  session_id TEXT NOT NULL,
  worker_name TEXT,
  date TEXT NOT NULL,                  -- YYYY-MM-DD (KST)
  status TEXT NOT NULL,                -- 'present' | 'sick' | 'absent'
  note TEXT,
  recorded_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(company_id, building_slug, session_id, date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_scope ON worker_attendance(company_id, building_slug, date);

-- Per-user NightOps AI chat history (strictly scoped to company + building + session).
CREATE TABLE IF NOT EXISTS ai_messages (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,                  -- 'user' | 'assistant'
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_messages_session ON ai_messages(session_id, created_at);
