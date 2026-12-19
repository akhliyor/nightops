-- NightOps v2 — accounts (Google / Kakao / Telegram 1-tap), incremental merge, live messaging, Telegram bot

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  name TEXT,
  via TEXT,                 -- 'google' | 'kakao' | 'telegram'
  google_id TEXT,
  kakao_id TEXT,
  telegram_id TEXT,
  telegram_chat_id TEXT,
  telegram_link_token TEXT,
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_users_google ON users(google_id);
CREATE INDEX IF NOT EXISTS idx_users_kakao ON users(kakao_id);
CREATE INDEX IF NOT EXISTS idx_users_telegram ON users(telegram_id);
CREATE INDEX IF NOT EXISTS idx_users_tg_link ON users(telegram_link_token);

-- Login sessions (distinct from the operational shift session in `sessions`)
CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- 1-tap native Telegram app sign-in codes
CREATE TABLE IF NOT EXISTS telegram_login_codes (
  code TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'pending',   -- 'pending' | 'done' | 'claimed'
  user_id TEXT,
  session_token TEXT,
  created_at INTEGER NOT NULL,
  claimed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tg_login_created ON telegram_login_codes(created_at);

-- Operational session ← account link + Telegram chat link for push notifications
ALTER TABLE sessions ADD COLUMN user_id TEXT;
ALTER TABLE sessions ADD COLUMN telegram_chat_id TEXT;
ALTER TABLE sessions ADD COLUMN telegram_link_token TEXT;
ALTER TABLE sessions ADD COLUMN notify_telegram INTEGER DEFAULT 1;

-- Messages: direct-target worker + translation cache + read flag
ALTER TABLE messages ADD COLUMN to_session_id TEXT;
ALTER TABLE messages ADD COLUMN read_by_worker INTEGER DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(shift_id, to_session_id, created_at);
