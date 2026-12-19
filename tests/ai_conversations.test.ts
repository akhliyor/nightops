import { describe, expect, it } from 'vitest';
import { handleAiConversationDelete } from '../worker/src/index';

/** Tiny in-memory D1 stand-in for the ai_conversations / ai_messages delete queries. */
class FakeDB {
  conversations: any[] = [];
  messages: any[] = [];
  prepare(sql: string) { return new FakeStmt(this, sql.replace(/\s+/g, ' ').trim()); }
}

class FakeStmt {
  params: any[] = [];
  constructor(private db: FakeDB, private sql: string) {}
  bind(...p: any[]) { const s = new FakeStmt(this.db, this.sql); s.params = p; return s; }
  async first() { const rows = this.exec(); return rows[0] ?? null; }
  async all() { return { results: this.exec() }; }
  async run() { this.exec(); return { success: true }; }
  private exec(): any[] {
    const { db, sql, params } = this;
    if (sql.startsWith('SELECT id FROM ai_conversations WHERE id = ?1 AND user_key = ?2 AND company_id = ?3 AND building_slug = ?4 AND role = ?5')) {
      const [id, user_key, company_id, building_slug, role] = params;
      return db.conversations.filter((c) => c.id === id && c.user_key === user_key && c.company_id === company_id && c.building_slug === building_slug && c.role === role);
    }
    if (sql.startsWith('DELETE FROM ai_messages WHERE conversation_id = ?1 AND company_id = ?2 AND building_slug = ?3')) {
      const [conversation_id, company_id, building_slug] = params;
      db.messages = db.messages.filter((m) => !(m.conversation_id === conversation_id && m.company_id === company_id && m.building_slug === building_slug));
      return [];
    }
    if (sql.startsWith('DELETE FROM ai_conversations WHERE id = ?1 AND user_key = ?2 AND company_id = ?3 AND building_slug = ?4 AND role = ?5')) {
      const [id, user_key, company_id, building_slug, role] = params;
      db.conversations = db.conversations.filter((c) => !(c.id === id && c.user_key === user_key && c.company_id === company_id && c.building_slug === building_slug && c.role === role));
      return [];
    }
    throw new Error('unexpected SQL: ' + sql);
  }
}

const envWith = (db: FakeDB) => ({ DB: db } as any);

function seed() {
  const db = new FakeDB();
  db.conversations = [
    { id: 'c1', user_key: 'u1', company_id: 'co1', building_slug: 'b1', role: 'worker', title: 'Mine' },
    { id: 'c2', user_key: 'u1', company_id: 'co1', building_slug: 'b1', role: 'worker', title: 'Other chat' },
    { id: 'c3', user_key: 'u2', company_id: 'co1', building_slug: 'b1', role: 'worker', title: 'Someone else' },
    { id: 'c4', user_key: 'u1', company_id: 'co1', building_slug: 'b1', role: 'manager', title: 'Manager view' },
    { id: 'c5', user_key: 'u1', company_id: 'co2', building_slug: 'b1', role: 'worker', title: 'Other company' },
    { id: 'c6', user_key: 'u1', company_id: 'co1', building_slug: 'b2', role: 'worker', title: 'Other building' },
  ];
  db.messages = [
    { id: 'm1', conversation_id: 'c1', company_id: 'co1', building_slug: 'b1', content: 'hi' },
    { id: 'm2', conversation_id: 'c1', company_id: 'co1', building_slug: 'b1', content: 'hello' },
    { id: 'm3', conversation_id: 'c2', company_id: 'co1', building_slug: 'b1', content: 'keep' },
    { id: 'm4', conversation_id: 'c3', company_id: 'co1', building_slug: 'b1', content: 'not yours' },
  ];
  return db;
}

const req = (role?: string) => new URL(`https://nightops.useclasspilot.com/api/ai/conversations/c1${role ? `?role=${role}` : ''}`);
const sess = (over: Record<string, any> = {}) => ({ user_id: 'u1', company_id: 'co1', building_slug: 'b1', ...over });

describe('v3.0.7 — DELETE /api/ai/conversations/:id (strict tenant + user + role scope)', () => {
  it('deletes the owner’s conversation and its messages only', async () => {
    const db = seed();
    const res = await handleAiConversationDelete(envWith(db), req(), 'c1', sess());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, deleted: 'c1' });
    expect(db.conversations.map((c) => c.id)).not.toContain('c1');
    expect(db.messages.filter((m) => m.conversation_id === 'c1')).toHaveLength(0);
    // Other conversations, other users' messages and other scopes are untouched.
    expect(db.conversations.map((c) => c.id)).toEqual(['c2', 'c3', 'c4', 'c5', 'c6']);
    expect(db.messages.map((m) => m.id)).toEqual(['m3', 'm4']);
  });

  it('returns 404 for a different signed-in user (cross-user access) and keeps data intact', async () => {
    const db = seed();
    const res = await handleAiConversationDelete(envWith(db), req(), 'c3', sess({ user_id: 'u1' }));
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('not_found');
    expect(db.conversations.some((c) => c.id === 'c3')).toBe(true);
    expect(db.messages.some((m) => m.id === 'm4')).toBe(true);
  });

  it('returns 404 for a demo session whose session id differs (user_key = s:<session id>)', async () => {
    const db = seed();
    db.conversations.push({ id: 'd1', user_key: 's:sessA', company_id: 'co1', building_slug: 'b1', role: 'worker', title: 'Demo' });
    const res = await handleAiConversationDelete(envWith(db), req(), 'd1', { id: 'sessB', company_id: 'co1', building_slug: 'b1' });
    expect(res.status).toBe(404);
    expect(db.conversations.some((c) => c.id === 'd1')).toBe(true);
  });

  it('returns 404 across company, building and role boundaries', async () => {
    const db = seed();
    expect((await handleAiConversationDelete(envWith(db), req(), 'c5', sess())).status).toBe(404); // other company
    expect((await handleAiConversationDelete(envWith(db), req(), 'c6', sess())).status).toBe(404); // other building
    expect((await handleAiConversationDelete(envWith(db), new URL('https://x/api/ai/conversations/c4?role=worker'), 'c4', sess())).status).toBe(404); // worker cannot delete manager chat
    expect(db.conversations.some((c) => c.id === 'c4')).toBe(true);
    // The manager-role owner can delete it when role=manager is supplied.
    const ok = await handleAiConversationDelete(envWith(db), new URL('https://x/api/ai/conversations/c4?role=manager'), 'c4', sess());
    expect(ok.status).toBe(200);
    expect(db.conversations.some((c) => c.id === 'c4')).toBe(false);
  });

  it('returns 404 for an unknown conversation id', async () => {
    const db = seed();
    const res = await handleAiConversationDelete(envWith(db), req(), 'nope', sess());
    expect(res.status).toBe(404);
  });
});
