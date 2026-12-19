-- NightOps v3.0.4 — NightOps AI conversations (per user + company + building + role)
-- plus multimodal car-photo → Car Memory / shift actions and Gemini primary model support.
CREATE TABLE IF NOT EXISTS ai_conversations (
  id TEXT PRIMARY KEY,
  user_key TEXT NOT NULL,              -- users.id when signed in, else 's:<session_id>' (demo)
  company_id TEXT NOT NULL,
  building_slug TEXT NOT NULL,
  role TEXT NOT NULL,                  -- 'worker' | 'manager'
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_scope ON ai_conversations(user_key, company_id, building_slug, role, updated_at);
ALTER TABLE ai_messages ADD COLUMN conversation_id TEXT;
CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation ON ai_messages(conversation_id, created_at);
