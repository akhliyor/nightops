import { describe, expect, it } from 'vitest';
import { upsertUserBy } from '../worker/src/index';

/** Tiny in-memory D1 stand-in covering only the SQL used by the identity-matching helpers. */
class FakeDB {
  users: any[] = [];
  identities: any[] = [];
  seq = 0;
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
    let m: RegExpMatchArray | null;
    if ((m = sql.match(/^SELECT (?:user_id|id, user_id) FROM user_identities WHERE provider = \?1 AND provider_user_id = \?2/))) {
      const row = db.identities.find((i) => i.provider === params[0] && i.provider_user_id === params[1]);
      return row ? [{ id: row.id, user_id: row.user_id }] : [];
    }
    if ((m = sql.match(/^SELECT \* FROM users WHERE (google_id|kakao_id|telegram_id) = \?1/))) {
      return db.users.filter((u) => u[m![1]] === params[0]);
    }
    if (/^SELECT \* FROM users WHERE id = \?1/.test(sql)) return db.users.filter((u) => u.id === params[0]);
    if (/^SELECT u\.\* FROM user_identities i JOIN users u ON u\.id = i\.user_id WHERE lower\(i\.email\) = \?1/.test(sql)) {
      const hits = db.identities.filter((i) => (i.email || '').toLowerCase() === String(params[0]).toLowerCase());
      const users = hits.map((i) => db.users.find((u) => u.id === i.user_id)).filter(Boolean).sort((a, b) => a.created_at - b.created_at);
      return users.slice(0, 1);
    }
    if (/^SELECT \* FROM users WHERE lower\(email\) = \?1/.test(sql)) {
      return db.users.filter((u) => (u.email || '').toLowerCase() === String(params[0]).toLowerCase()).slice(0, 1);
    }
    if (/^INSERT OR IGNORE INTO user_identities/.test(sql)) {
      const [id, user_id, provider, provider_user_id, email, display_name, created_at] = params;
      if (!db.identities.some((i) => i.provider === provider && i.provider_user_id === provider_user_id)) {
        db.identities.push({ id, user_id, provider, provider_user_id, email, display_name, created_at });
      }
      return [];
    }
    if (/^UPDATE user_identities SET email = COALESCE\(\?1, email\)/.test(sql)) {
      const row = db.identities.find((i) => i.id === params[2]);
      if (row) { if (params[0]) row.email = params[0]; if (params[1]) row.display_name = params[1]; }
      return [];
    }
    if ((m = sql.match(/^UPDATE users SET (google_id|kakao_id|telegram_id) = \?2 WHERE id = \?1/))) {
      const u = db.users.find((x) => x.id === params[0]);
      if (u && (!/AND \(.*IS NULL/.test(sql) || !u[m[1]])) u[m[1]] = params[1];
      return [];
    }
    if (/^UPDATE users SET email = \?2 WHERE id = \?1 AND \(email LIKE \?3 OR email IS NULL\)/.test(sql)) {
      const u = db.users.find((x) => x.id === params[0]);
      if (u && (!u.email || String(u.email).includes('@login.nightops.app'))) u.email = params[1];
      return [];
    }
    if (/^UPDATE users SET email = \?2 WHERE id = \?1/.test(sql)) {
      const u = db.users.find((x) => x.id === params[0]);
      if (u) u.email = params[1];
      return [];
    }
    if (/^INSERT INTO users \(id, email, name, via, google_id, kakao_id, telegram_id, created_at\)/.test(sql)) {
      const [id, email, name, via, google_id, kakao_id, telegram_id, created_at] = params;
      db.users.push({ id, email, name, via, google_id, kakao_id, telegram_id, created_at });
      return [];
    }
    throw new Error('FakeDB unhandled SQL: ' + sql);
  }
}

const envWith = (db: FakeDB) => ({ DB: db } as any);

describe('1 person = 1 account — provider identity matching order', () => {
  it('returning provider identity resolves to the same user (no duplicate)', async () => {
    const db = new FakeDB();
    const env = envWith(db);
    const first = await upsertUserBy(env, 'google', 'g-1', 'Ali', 'ali@example.com', { verifiedEmail: true });
    const again = await upsertUserBy(env, 'google', 'g-1', 'Ali', 'ali@example.com', { verifiedEmail: true });
    expect(again.id).toBe(first.id);
    expect(db.users.length).toBe(1);
    expect(db.identities.length).toBe(1);
  });

  it('matches a new provider by VERIFIED email across user_identities / users and links to the same user_id', async () => {
    const db = new FakeDB();
    const env = envWith(db);
    const google = await upsertUserBy(env, 'google', 'g-2', 'Ali', 'ali@gmail.com', { verifiedEmail: true });
    const kakao = await upsertUserBy(env, 'kakao', 'k-2', '알리', 'ALI@gmail.com', { verifiedEmail: true });
    expect(kakao.id).toBe(google.id);
    expect(db.users.length).toBe(1);
    expect(db.identities.map((i) => i.provider).sort()).toEqual(['google', 'kakao']);
    expect(db.users[0].kakao_id).toBe('k-2');
  });

  it('does NOT merge on an unverified email — creates a separate account instead', async () => {
    const db = new FakeDB();
    const env = envWith(db);
    const google = await upsertUserBy(env, 'google', 'g-3', 'Ali', 'ali@gmail.com', { verifiedEmail: true });
    const kakao = await upsertUserBy(env, 'kakao', 'k-3', 'Ali', 'ali@gmail.com', { verifiedEmail: false });
    expect(kakao.id).not.toBe(google.id);
    expect(db.users.length).toBe(2);
  });

  it('Telegram (no email) resolves by telegram provider id only — second login stays one account', async () => {
    const db = new FakeDB();
    const env = envWith(db);
    const a = await upsertUserBy(env, 'telegram', '609448848', 'Ali');
    const b = await upsertUserBy(env, 'telegram', '609448848', 'Ali');
    expect(b.id).toBe(a.id);
    expect(db.users.length).toBe(1);
    expect(a.email).toContain('telegram_609448848@login.nightops.app');
    expect(db.identities[0].provider).toBe('telegram');
  });

  it('signed-in linkUserId attaches Google/Kakao/Telegram to the CURRENT user instead of creating a new account', async () => {
    const db = new FakeDB();
    const env = envWith(db);
    const base = await upsertUserBy(env, 'telegram', '777', 'Ali');
    const linked = await upsertUserBy(env, 'google', 'g-777', 'Ali', 'ali777@gmail.com', { verifiedEmail: true, linkUserId: base.id });
    expect(linked.id).toBe(base.id);
    expect(db.users.length).toBe(1);
    expect(db.identities.map((i) => i.provider).sort()).toEqual(['google', 'telegram']);
    expect(db.users[0].google_id).toBe('g-777');
    expect(db.users[0].email).toBe('ali777@gmail.com');
  });

  it('refuses to steal a provider identity that already belongs to a different account (conflict → null)', async () => {
    const db = new FakeDB();
    const env = envWith(db);
    const owner = await upsertUserBy(env, 'google', 'g-999', 'Owner', 'owner@gmail.com', { verifiedEmail: true });
    const other = await upsertUserBy(env, 'telegram', '888', 'Other');
    const res = await upsertUserBy(env, 'google', 'g-999', 'Other', 'other@gmail.com', { verifiedEmail: true, linkUserId: other.id });
    expect(res).toBeNull();
    expect(db.users.length).toBe(2);
    expect(db.identities.find((i) => i.provider === 'google' && i.provider_user_id === 'g-999').user_id).toBe(owner.id);
  });

  it('backfills identity rows from legacy users columns (kakao_id etc.) without creating a duplicate', async () => {
    const db = new FakeDB();
    db.users.push({ id: 'us_legacy', email: 'old@login.nightops.app', name: 'Ali', via: 'kakao', google_id: null, kakao_id: 'k-legacy', telegram_id: null, created_at: 100 });
    const env = envWith(db);
    const res = await upsertUserBy(env, 'kakao', 'k-legacy', 'Ali', 'new@gmail.com', { verifiedEmail: true });
    expect(res.id).toBe('us_legacy');
    expect(db.users.length).toBe(1);
    expect(db.identities.length).toBe(1);
    expect(res.email).toBe('new@gmail.com');
  });
});
