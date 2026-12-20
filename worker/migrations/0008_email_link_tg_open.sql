-- NightOps v3.0.13 — real Email 6-digit sign-in / link codes + one-time Telegram app-open handoff tokens.

CREATE TABLE IF NOT EXISTS email_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'login',   -- 'login' | 'link'
  user_id TEXT,                            -- link purpose: the signed-in account the code is bound to
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  ip TEXT,
  consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_email_codes_lookup ON email_codes(email, purpose, consumed_at);
CREATE INDEX IF NOT EXISTS idx_email_codes_ip ON email_codes(ip, created_at);

CREATE TABLE IF NOT EXISTS tg_open_tokens (
  nonce TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tg_open_expires ON tg_open_tokens(expires_at);
