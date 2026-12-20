import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import worker, { authUserFromCookie, isAccountDeleteConfirm } from '../worker/src/index';

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

describe('security hardening — response headers & CORS', () => {
  it('/api/health carries the full security header set and a strict CSP', async () => {
    const res = await (worker as any).fetch(new Request('https://nightops.useclasspilot.com/api/health'), {} as any);
    expect(res.status).toBe(200);
    const h = res.headers;
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('x-frame-options')).toBe('DENY');
    expect(h.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(h.get('permissions-policy')).toContain('camera=(self)');
    expect(h.get('strict-transport-security')).toContain('max-age=31536000');
    const csp = h.get('content-security-policy') || '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).not.toContain('*');
  });

  it('CORS is the canonical origin (never a wildcard) with Vary: Origin', async () => {
    const res = await (worker as any).fetch(new Request('https://nightops.useclasspilot.com/api/health'), {} as any);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://nightops.useclasspilot.com');
    expect(res.headers.get('access-control-allow-origin')).not.toBe('*');
    expect(res.headers.get('vary')).toBe('Origin');

    const pre = await (worker as any).fetch(
      new Request('https://nightops.useclasspilot.com/api/health', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }),
      {} as any,
    );
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('https://nightops.useclasspilot.com');
  });

  it('public/_headers mirrors HSTS and the CSP for static assets', () => {
    const h = read('public/_headers');
    expect(h).toContain('Strict-Transport-Security: max-age=31536000; includeSubDomains');
    expect(h).toContain('Content-Security-Policy: default-src \'self\'');
    expect(h).toContain("frame-ancestors 'none'");
    expect(h).toContain('X-Content-Type-Options: nosniff');
    expect(h).toContain('X-Frame-Options: DENY');
    expect(h).toContain('X-XSS-Protection: 0');
    expect(h).not.toMatch(/Content-Security-Policy:[^\n]*\*/);
  });
});

describe('security hardening — auth helpers', () => {
  it('account deletion confirm: real email must match; provider-only accounts confirm with a delete word', () => {
    expect(isAccountDeleteConfirm('Crew@Example.com ', 'crew@example.com')).toBe(true);
    expect(isAccountDeleteConfirm('someone-else@example.com', 'crew@example.com')).toBe(false);
    expect(isAccountDeleteConfirm('delete', '')).toBe(true);
    expect(isAccountDeleteConfirm('o‘chirish', '')).toBe(true);
    expect(isAccountDeleteConfirm('삭제', '')).toBe(true);
    expect(isAccountDeleteConfirm('yes', '')).toBe(false);
    expect(isAccountDeleteConfirm('delete', 'crew@example.com')).toBe(false);
  });

  it('np_uid hint cookie fails closed without SESSION_SECRET or with a bad signature', async () => {
    const req = (cookie: string) => new Request('https://nightops.useclasspilot.com/api/auth/me', { headers: { Cookie: cookie } });
    const far = Date.now() + 86_400_000;
    expect(await authUserFromCookie({ SESSION_SECRET: '', DB: {} } as any, req(`np_uid=us_1.${far}.abc`) as any)).toBeNull();
    const noSig = { SESSION_SECRET: 's', DB: { prepare: () => ({ bind: () => ({ first: async () => ({ id: 'us_1' }) }) }) } };
    expect(await authUserFromCookie(noSig as any, req(`np_uid=us_1.${far}.deadbeef`) as any)).toBeNull();
    const expired = { SESSION_SECRET: 's', DB: noSig.DB };
    expect(await authUserFromCookie(expired as any, req('np_uid=us_1.1000.00000000000000000000000000000000') as any)).toBeNull();
  });
});

describe('security hardening — route gates wired in the Worker', () => {
  const src = read('worker/src/index.ts');

  it('atomic rate-limit upsert and memory fast path are in place', () => {
    expect(src).toContain('ON CONFLICT(bucket_key) DO UPDATE SET');
    expect(src).toContain('WHERE rate_limits.window_start <= ?6 OR rate_limits.count < ?7');
    expect(src).toContain('function rateLimit(key: string, limit: number, windowMs: number): boolean');
  });

  it('paid AI / OCR / translate / shift routes are rate-limited (session and IP keys)', () => {
    for (const needle of [
      '`ai:ip:${clientIp(request)}`',
      '`ai:${sess.id}`',
      '`aiday:${sess.id}`',
      '`extract:ip:${clientIp(request)}`',
      '`extractday:${sess.id}`',
      '`translate:ip:${clientIp(request)}`',
      '`translateday:${sess.id}`',
      '`merge:ip:${clientIp(request)}`',
      '`merge:${sess.id}`',
      '`sync:${sess.id}`',
      '`report:${sess.id}`',
      '`message:${sess.id}`',
      '`demo:${clientIp(request)}`',
      '`photos:ip:${clientIp(request)}`',
    ]) expect(src).toContain(needle);
  });

  it('manager-only actions: invite rotation and custom building creation check the role', () => {
    const rotate = src.slice(src.indexOf('async function handleInviteRotate'), src.indexOf('async function handleInviteRotate') + 400);
    expect(rotate).toContain("if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);");
    const building = src.slice(src.indexOf('async function handleBuildingCreate'), src.indexOf('async function handleBuildingCreate') + 400);
    expect(building).toContain("if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);");
  });

  it('Telegram webhook can require the secret-token header', () => {
    expect(src).toContain("request.headers.get('x-telegram-bot-api-secret-token')");
    expect(src).toContain('bad_webhook_secret');
  });

  it('outer error handler stays generic (no stack/SQL text to clients)', () => {
    expect(src).toContain("return err('internal error', 500, 'internal_error');");
  });
});

describe('security hardening — documentation set & zero personal data', () => {
  const docs = ['SECURITY.md', 'docs/security/AUTH.md', 'docs/security/DATA_SECURITY.md', 'docs/security/THREAT_MODEL.md', 'docs/security/SECURITY_CHECKLIST.md'];

  it('all five documents exist and SECURITY.md links them', () => {
    for (const d of docs) {
      expect(existsSync(resolve(root, d))).toBe(true);
      expect(read(d).length).toBeGreaterThan(2000);
    }
    const sec = read('SECURITY.md');
    for (const d of docs.slice(1)) expect(sec).toContain(d);
    expect(read('README.md')).toContain('docs/security/');
  });

  it('no personal name, mailbox, phone number or student id in docs, Worker, tests or contributing guide', () => {
    const files = [...docs, 'README.md', 'CONTRIBUTING.md', 'worker/src/index.ts', 'tests/account.test.ts'];
    // Patterns are assembled so this test file itself never spells the personal values.
    const org = ['akhl', 'iyor'].join('');
    const oldOrg = ['abdulhamidov', 'ahliyor0222-svg'].join('');
    const patterns = [
      new RegExp(org, 'i'), // GitHub org URLs (github.com/<org>/…) are the only allowed occurrence
      new RegExp(['abdulhamidov', 'ahliyor0222'].join(''), 'i'),
      new RegExp(['abdulkhamidov', 'akhliyor'].join(''), 'i'),
      new RegExp(['5957', '[\\s-]?0222'].join('')),
      new RegExp(['a2023', '690634'].join(''), 'i'),
    ];
    const hits: string[] = [];
    for (const f of files) {
      read(f).split('\n').forEach((line, i) => {
        const allowedUrl = line.includes(`github.com/${org}/`) || line.includes(`github.com/${oldOrg}/`);
        for (const re of patterns.slice(allowedUrl ? 1 : 0)) {
          if (re.test(line)) hits.push(`${f}:${i + 1}`);
        }
      });
    }
    expect(hits).toEqual([]);
  });
});
