/* NightOps v2 API Worker — Cloudflare Workers + D1 + R2 + Workers AI, serving the built PWA assets too.
 *
 * v2 adds: Iqra-grade design heritage, Landing + Google / KakaoTalk / 1-tap Telegram auth,
 * multi-tenant onboarding, incremental shift merge (POST /api/shifts/:id/merge),
 * manager → worker live messaging + Telegram bot (worker/src/telegram.ts lives in this file).
 */
import { BUILDING_CATALOG, COMPANY_PRESETS, getCatalogBuilding, makeCustomBuilding, zonesByFloor } from '../../src/shared/catalog';
import { parseDispatch, SAMPLE_DISPATCH, plateLast4, redactPlates, stripPlatesForPush } from '../../src/shared/parser';
import { optimizeRoute, mergeRemainingRoute, RETURN_TAIL_SECTION } from '../../src/shared/route';
import { glossaryTranslate, TAG_DEFS } from '../../src/shared/glossary';
import type { BuildingMap, Job, Lang, ParsedJob, Shift, TagKey, Zone } from '../../src/shared/types';

interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS: Fetcher;
  AI?: { run: (model: string, input: unknown) => Promise<any> };
  AI_MODEL?: string;
  SESSION_SECRET?: string;
  APP_BASE_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  KAKAO_CLIENT_ID?: string;
  KAKAO_CLIENT_SECRET?: string;
  KAKAO_REDIRECT_URI?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
}

type D1Database = any;
type R2Bucket = any;
type Fetcher = any;

const VERSION = '2.0.0';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_DAYS = 30;
const OAUTH_STATE_COOKIE = 'np_oauth_state';
const TELEGRAM_LOGIN_TTL_MS = 10 * 60_000;
const TELEGRAM_LOGIN_GRACE_MS = 30_000;
const DEFAULT_KAKAO_CLIENT_ID = 'fb042a7c9e549f335592166f3e253153';
const CANONICAL_ORIGIN = 'https://nightops.useclasspilot.com';

function cors(): Record<string, string> {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, x-np-token, x-np-auth, authorization',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  };
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(), ...extra },
  });
}

function err(message: string, status = 400, code?: string): Response {
  return json({ error: message, code }, status);
}

function redirect(location: string, extra: Record<string, string> = {}): Response {
  return new Response(null, { status: 302, headers: { Location: location, ...cors(), ...extra } });
}

function uid(prefix = ''): string {
  const b = new Uint8Array(10);
  crypto.getRandomValues(b);
  const hex = Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
  return prefix ? `${prefix}_${hex}` : hex;
}

function nowMs() { return Date.now(); }

function todayKST(): string {
  return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken(bytes = 32): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))));
const b64url = (s: string) => btoa(String.fromCharCode(...enc.encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => dec.decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

const hasHangul = (s: string) => /[\u3100-\u318f\uac00-\ud7af\u1100-\u11ff]/.test(s);

// ── row mappers ───────────────────────────────────────────────────────────────
function rowToBuilding(r: any): BuildingMap {
  return {
    slug: r.slug, name: r.name, name_ko: r.name_ko ?? undefined, address: r.address ?? undefined,
    region: r.region ?? undefined, underground_levels: r.underground_levels ?? 'B1', total_spaces: r.total_spaces ?? 0,
    area_residential: r.area_residential ?? undefined, area_commercial: r.area_commercial ?? undefined,
    source: r.source === 'custom' ? 'custom' : 'catalog', is_catalog: !!r.is_catalog,
    floors: JSON.parse(r.floors_json || '[]'),
    floor_alias: r.floor_alias_json ? JSON.parse(r.floor_alias_json) : undefined,
    floor_order: r.floor_order_json ? JSON.parse(r.floor_order_json) : undefined,
    wash_window: r.wash_window ?? undefined, access_notes: r.access_notes ?? undefined,
  };
}

function rowToJob(r: any): Job {
  return {
    id: r.id, shift_id: r.shift_id, company_id: r.company_id, building_id: r.building_slug,
    floor_code: r.floor_code || '', pillar_code: r.pillar_code || '',
    plate: r.plate != null ? plateLast4(String(r.plate)) : null,
    plate_key: r.plate_key != null ? plateLast4(String(r.plate_key)) : null, model_text: r.model_text ?? null,
    tags: JSON.parse(r.tags_json || '[]') as TagKey[], note_original: r.note_original ?? null,
    note_translated: JSON.parse(r.note_translated_json || '{}'),
    assigned_worker_id: r.assigned_worker_id ?? null, assigned_session_id: r.assigned_worker_id ?? null, assigned_name: r.assigned_name ?? null,
    route_order: r.route_order ?? 0, route_section: r.route_section ?? undefined,
    walk_seconds_est: r.walk_seconds_est ?? undefined, status: r.status || 'queued',
    source: r.source || 'dispatch_parse', raw_line: r.raw_line ? redactPlates(r.raw_line) : null,
    needs_review: !!r.needs_review, confidence: r.confidence ?? undefined,
    started_at: r.started_at ?? null, done_at: r.done_at ?? null, duration_sec: r.duration_sec ?? null,
    skip_reason: r.skip_reason ?? null, issue_note: r.issue_note ?? null, manager_reply: r.manager_reply ?? null,
    photo_count: r.photo_count ?? 0, client_uuid: r.client_uuid ?? undefined,
    created_at: r.created_at ?? undefined, updated_at: r.updated_at ?? undefined,
  };
}

function rowToVehicle(r: any) {
  return {
    id: r.id, company_id: r.company_id, building_id: r.building_slug,
    plate_key: plateLast4(String(r.plate_key || '')),
    plate_display: plateLast4(String(r.plate_display || r.plate_key || '')), model: r.model || '', color: r.color || '',
    size_class: r.size_class || undefined, notes: r.notes || '',
    scratch_notes: JSON.parse(r.scratch_notes_json || '[]'),
    last_floor_code: r.last_floor_code ?? null, last_pillar_code: r.last_pillar_code ?? null,
    last_washed_at: r.last_washed_at ?? null, seen_count: r.seen_count ?? 0,
    created_at: r.created_at ?? undefined, updated_at: r.updated_at ?? undefined,
  };
}

function rowToMessage(r: any) {
  let translations: Record<string, string> = {};
  try { translations = JSON.parse(r.translations_json || '{}'); } catch { translations = {}; }
  return {
    id: r.id, shift_id: r.shift_id, job_id: r.job_id ?? null, from_role: r.from_role || 'manager',
    from_name: r.from_name || '', to_session_id: r.to_session_id ?? null,
    original_text: r.original_text || '', original_lang: r.original_lang || 'ko',
    translations, kind: r.kind || 'chat', created_at: r.created_at || 0,
    read_by_worker: !!r.read_by_worker,
  };
}

function rowToShift(r: any): Shift {
  return {
    id: r.id, company_id: r.company_id, building_id: r.building_slug, date: r.date,
    starts_at: r.starts_at, ends_at: r.ends_at, status: r.status,
    raw_dispatch_text: r.raw_dispatch_text ? redactPlates(r.raw_dispatch_text) : null,
    floor_order: r.floor_order_json ? JSON.parse(r.floor_order_json) : undefined,
    created_at: r.created_at,
  };
}

// ── domain helpers ────────────────────────────────────────────────────────────
async function ensureBuilding(env: Env, slugOrName: { slug?: string; name?: string; levels?: number }, companyId: string | null = null): Promise<BuildingMap | null> {
  if (slugOrName.slug) {
    const existing = await env.DB.prepare('SELECT * FROM buildings WHERE slug = ?').bind(slugOrName.slug).first();
    if (existing) {
      // Tenant isolation: a custom building created by another company is invisible and un-linkable.
      if (!existing.is_catalog && existing.created_by_company_id && companyId && existing.created_by_company_id !== companyId) return null;
      return rowToBuilding(existing);
    }
    const cat = getCatalogBuilding(slugOrName.slug);
    if (cat) { await insertBuilding(env, cat, null); return cat; }
    return null;
  }
  const name = (slugOrName.name || 'Custom Building').trim().slice(0, 80);
  const levels = Math.min(7, Math.max(1, Number(slugOrName.levels) || 3));
  const slug = `custom-${uid('')}`.slice(0, 24);
  const b = makeCustomBuilding(name, levels, slug);
  await insertBuilding(env, b, companyId);
  return b;
}

async function insertBuilding(env: Env, b: BuildingMap, companyId: string | null) {
  await env.DB.prepare(
    `INSERT OR IGNORE INTO buildings (id, slug, name, name_ko, address, region, underground_levels, total_spaces,
      area_residential, area_commercial, source, is_catalog, created_by_company_id, floors_json, floor_alias_json,
      floor_order_json, wash_window, access_notes, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(
    `bd_${b.slug}`, b.slug, b.name, b.name_ko ?? null, b.address ?? null, b.region ?? null,
    b.underground_levels, b.total_spaces ?? 0, b.area_residential ?? null, b.area_commercial ?? null,
    b.source, b.is_catalog ? 1 : 0, companyId, JSON.stringify(b.floors),
    b.floor_alias ? JSON.stringify(b.floor_alias) : null,
    b.floor_order ? JSON.stringify(b.floor_order) : null, b.wash_window ?? null, b.access_notes ?? null, nowMs(),
  ).run();
}

async function getBuilding(env: Env, slug: string): Promise<BuildingMap | null> {
  const row = await env.DB.prepare('SELECT * FROM buildings WHERE slug = ?').bind(slug).first();
  if (row) return rowToBuilding(row);
  const cat = getCatalogBuilding(slug);
  if (cat) { await insertBuilding(env, cat, null); return cat; }
  return null;
}

async function linkCompanyBuilding(env: Env, companyId: string, slug: string) {
  await env.DB.prepare('INSERT OR IGNORE INTO company_buildings (id, company_id, building_slug, is_active, created_at) VALUES (?,?,?,?,?)')
    .bind(uid('cb'), companyId, slug, 1, nowMs()).run();
}

async function generateInviteCode(env: Env, companyId: string, buildingSlug: string, role = 'worker', prefixHint = ''): Promise<string> {
  let prefix = (prefixHint.match(/[A-Za-z]/g) || []).join('').toUpperCase().slice(0, 3);
  if (prefix.length < 3) prefix = (prefix + 'NOP').slice(0, 3);
  for (let attempt = 0; attempt < 12; attempt++) {
    const rnd = Array.from(crypto.getRandomValues(new Uint8Array(3))).map((x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join('');
    const code = `${prefix}-${rnd}`;
    const exists = await env.DB.prepare('SELECT code FROM invite_codes WHERE code = ?').bind(code).first();
    if (!exists) {
      await env.DB.prepare('INSERT INTO invite_codes (code, company_id, building_slug, role, created_by, created_at) VALUES (?,?,?,?,?,?)')
        .bind(code, companyId, buildingSlug, role, null, nowMs()).run();
      return code;
    }
  }
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(6))).map((x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join('');
  const code = `${rnd.slice(0, 3)}-${rnd.slice(3)}`;
  await env.DB.prepare('INSERT OR IGNORE INTO invite_codes (code, company_id, building_slug, role, created_by, created_at) VALUES (?,?,?,?,?,?)')
    .bind(code, companyId, buildingSlug, role, null, nowMs()).run();
  return code;
}

async function activeInviteCode(env: Env, companyId: string, buildingSlug: string): Promise<string | undefined> {
  const row = await env.DB.prepare('SELECT code FROM invite_codes WHERE company_id = ? AND building_slug = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1')
    .bind(companyId, buildingSlug).first();
  return row?.code;
}

async function authSession(env: Env, request: Request, url: URL): Promise<any | null> {
  const token = request.headers.get('x-np-token') || url.searchParams.get('token');
  if (!token) return null;
  return env.DB.prepare('SELECT * FROM sessions WHERE token = ?').bind(token).first();
}

async function touchSession(env: Env, sess: any) {
  await env.DB.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').bind(nowMs(), sess.id).run();
}

async function latestShiftFor(env: Env, companyId: string, buildingSlug: string): Promise<any | null> {
  return env.DB.prepare('SELECT * FROM shifts WHERE company_id = ? AND building_slug = ? ORDER BY created_at DESC LIMIT 1')
    .bind(companyId, buildingSlug).first();
}

async function recentMessages(env: Env, companyId: string, shiftId: string | null, sessionId: string, limit = 60, buildingSlug: string | null = null, isManager = false) {
  if (!shiftId) return [];
  // Per-worker isolation: managers see the whole shift thread; a worker sees only
  // team broadcasts (no target), messages addressed to them, and their own messages.
  const visibility = isManager
    ? `1=1`
    : `((to_session_id IS NULL AND from_role IN ('manager','system')) OR to_session_id = ? OR from_session_id = ?)`;
  const params: any[] = [companyId, shiftId];
  if (!isManager) params.push(sessionId, sessionId);
  if (buildingSlug) params.push(buildingSlug);
  params.push(limit);
  const r = await env.DB.prepare(
    `SELECT * FROM messages WHERE company_id = ? AND shift_id = ? AND ${visibility}
       ${buildingSlug ? 'AND building_slug = ?' : ''}
     ORDER BY created_at ASC LIMIT ?`,
  ).bind(...params).all();
  return (r.results || []).map(rowToMessage);
}

/** Managers (and demo sessions) see the whole shift; a worker sees own + unassigned (team pool) jobs only. */
const seesAllJobs = (sess: any): boolean => sess.role === 'manager' || !!sess.demo;
function visibleJobsFor<T extends { assigned_worker_id?: string | null }>(jobs: T[], sess: any): T[] {
  if (seesAllJobs(sess)) return jobs;
  return jobs.filter((j) => !j.assigned_worker_id || j.assigned_worker_id === sess.id);
}

async function buildState(env: Env, sess: any, request?: Request, url?: URL) {
  const companyRow = await env.DB.prepare('SELECT * FROM companies WHERE id = ?').bind(sess.company_id).first();
  const building = await getBuilding(env, sess.building_slug);
  const cbRows = await env.DB.prepare(
    `SELECT b.* FROM company_buildings cb JOIN buildings b ON b.slug = cb.building_slug WHERE cb.company_id = ? ORDER BY cb.created_at ASC`,
  ).bind(sess.company_id).all();
  let buildings = (cbRows.results || []).map(rowToBuilding);
  if (building && !buildings.some((b: BuildingMap) => b.slug === building.slug)) buildings = [building, ...buildings];

  const shiftRow = await latestShiftFor(env, sess.company_id, sess.building_slug);
  const shift: Shift | null = shiftRow ? rowToShift(shiftRow) : null;
  let jobs: Job[] = [];
  if (shiftRow) {
    const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC, created_at ASC')
      .bind(shiftRow.id, sess.company_id, sess.building_slug).all();
    jobs = visibleJobsFor((jr.results || []).map(rowToJob), sess);
  }
  const vr = await env.DB.prepare(
    'SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? ORDER BY COALESCE(last_washed_at, updated_at, created_at) DESC LIMIT 500',
  ).bind(sess.company_id, sess.building_slug).all();
  const vehicles = (vr.results || []).map(rowToVehicle);

  let photos: any[] = [];
  if (shift) {
    const pr = await env.DB.prepare('SELECT * FROM job_photos WHERE company_id = ? AND building_slug = ? AND shift_id = ? ORDER BY uploaded_at DESC LIMIT 300')
      .bind(sess.company_id, sess.building_slug, shift.id).all();
    photos = (pr.results || []).map((p: any) => ({
      id: p.id, job_id: p.job_id, shift_id: p.shift_id, kind: p.kind, taken_at: p.taken_at,
      uploaded_at: p.uploaded_at, client_uuid: p.client_uuid,
    }));
  }
  const messages = await recentMessages(env, sess.company_id, shift?.id ?? null, sess.id, 60, sess.building_slug, seesAllJobs(sess));
  const invite = await activeInviteCode(env, sess.company_id, sess.building_slug);
  return {
    session: {
      id: sess.id, token: sess.token, company_id: sess.company_id,
      company_name: companyRow?.name ?? '', company_name_ko: companyRow?.name_ko ?? '',
      company_preset_key: companyRow?.preset_key ?? null,
      company_unverified: !!companyRow?.is_preset,
      building_id: building?.slug ?? sess.building_slug, building_slug: sess.building_slug,
      role: sess.role, name: sess.name, lang: sess.lang, invite_code: invite, demo: !!sess.demo,
      user_id: sess.user_id ?? null, created_at: sess.created_at,
      telegram_linked: !!sess.telegram_chat_id,
    },
    company: companyRow ? {
      id: companyRow.id, name: companyRow.name, name_ko: companyRow.name_ko,
      preset_key: companyRow.preset_key ?? null, is_preset: !!companyRow.is_preset,
      verified: false, trust: companyRow.is_preset ? 'unverified' : 'own',
    } : null,
    building, buildings, shift, jobs, vehicles, photos, messages,
    server_time: nowMs(),
  };
}

// ── auth: accounts (Google / Kakao / Telegram) ────────────────────────────────
function appBase(env: Env, request: Request): string {
  return (env.APP_BASE_URL || new URL(request.url).origin || CANONICAL_ORIGIN).replace(/\/$/, '');
}

const googleConfigured = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const kakaoConfigured = (env: Env) => Boolean(env.KAKAO_CLIENT_SECRET);
const kakaoClientId = (env: Env) => env.KAKAO_CLIENT_ID || DEFAULT_KAKAO_CLIENT_ID;
const kakaoRedirectUri = (env: Env, request: Request) => env.KAKAO_REDIRECT_URI || `${appBase(env, request)}/api/auth/kakao/callback`;
const googleRedirectUri = (env: Env, request: Request) => `${appBase(env, request)}/api/auth/google/callback`;
const telegramBotUsername = (env: Env) => env.TELEGRAM_BOT_USERNAME || 'nightops_uz_bot';

async function authUser(env: Env, request: Request): Promise<any | null> {
  const h = request.headers.get('Authorization') || '';
  const raw = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : (request.headers.get('x-np-auth') || '').trim();
  if (!raw || raw.length < 20) return null;
  const hash = await sha256Hex(raw);
  const row = await env.DB.prepare(
    `SELECT u.*, s.expires_at FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1`,
  ).bind(hash).first();
  if (!row) return null;
  if (Number(row.expires_at) < nowMs()) {
    await env.DB.prepare('DELETE FROM user_sessions WHERE token_hash = ?1').bind(hash).run();
    return null;
  }
  return row;
}

async function openLoginSession(env: Env, userId: string): Promise<string> {
  const token = randomToken(32);
  const hash = await sha256Hex(token);
  await env.DB.prepare('INSERT INTO user_sessions (token_hash, user_id, expires_at, created_at) VALUES (?1,?2,?3,?4)')
    .bind(hash, userId, nowMs() + SESSION_DAYS * 86_400_000, nowMs()).run();
  return token;
}

async function upsertUserBy(env: Env, provider: 'google' | 'kakao' | 'telegram', externalId: string, name: string, email?: string): Promise<any> {
  const col = provider === 'google' ? 'google_id' : provider === 'kakao' ? 'kakao_id' : 'telegram_id';
  const existing = await env.DB.prepare(`SELECT * FROM users WHERE ${col} = ?1`).bind(externalId).first();
  if (existing) return existing;
  let byEmail: any = null;
  if (email) byEmail = await env.DB.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first();
  if (byEmail) {
    await env.DB.prepare(`UPDATE users SET ${col} = ?1 WHERE id = ?2`).bind(externalId, byEmail.id).run();
    return byEmail;
  }
  const id = uid('us');
  const finalEmail = email || `${provider}_${externalId}@login.nightops.app`;
  const clean = (name || '').trim().slice(0, 40) || (provider === 'telegram' ? 'Telegram foydalanuvchi' : provider === 'kakao' ? 'Kakao foydalanuvchi' : 'NightOps user');
  await env.DB.prepare('INSERT INTO users (id, email, name, via, google_id, kakao_id, telegram_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)')
    .bind(id, finalEmail, clean, provider,
      provider === 'google' ? externalId : null,
      provider === 'kakao' ? externalId : null,
      provider === 'telegram' ? externalId : null,
      nowMs()).run();
  return env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(id).first();
}

async function latestOpsSessionForUser(env: Env, userId: string): Promise<any | null> {
  return env.DB.prepare('SELECT * FROM sessions WHERE user_id = ? AND demo = 0 ORDER BY created_at DESC LIMIT 1').bind(userId).first();
}

function publicUser(u: any) {
  return { id: u.id, name: u.name || '', email: String(u.email || '').includes('@login.nightops.app') ? '' : u.email || '', via: u.via || '' };
}

function stateCookie(state: string, request: Request): string {
  const secure = new URL(request.url).protocol === 'https:' ? ' Secure' : '';
  return `${OAUTH_STATE_COOKIE}=${state}; Path=/api/auth; Max-Age=600; HttpOnly; SameSite=Lax;${secure}`;
}

function clearStateCookie(): string {
  return `${OAUTH_STATE_COOKIE}=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Lax`;
}

function stateFromRequest(request: Request): string {
  const cookie = (request.headers.get('Cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${OAUTH_STATE_COOKIE}=`));
  return cookie ? cookie.slice(OAUTH_STATE_COOKIE.length + 1) : '';
}

function originOfState(state: string): string {
  const encoded = String(state || '').split('.')[1];
  if (!encoded) return '';
  try {
    const origin = unb64url(encoded);
    return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(origin) || /^https:\/\/([a-z0-9-]+\.)*useclasspilot\.com$/i.test(origin) || /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.workers\.dev$/i.test(origin) || /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.pages\.dev$/i.test(origin) ? origin : '';
  } catch { return ''; }
}

async function handleAuth(env: Env, request: Request, path: string, url: URL): Promise<Response | null> {
  if (path === '/api/auth/config') {
    return json({
      ok: true,
      google: googleConfigured(env),
      kakao: kakaoConfigured(env),
      telegram: Boolean(env.TELEGRAM_BOT_TOKEN),
      telegramBotUsername: telegramBotUsername(env),
      demo: true,
      version: VERSION,
    });
  }

  /* ── Google OAuth 2.0 ── */
  if (path === '/api/auth/google' && request.method === 'GET') {
    if (!googleConfigured(env)) return err('Google sign-in is not configured on this server.', 503, 'google_not_configured');
    const from = originOfState(`x.${b64url(url.searchParams.get('from') || '')}`) || appBase(env, request);
    const nonce = crypto.randomUUID().replace(/-/g, '');
    const state = `${nonce}.${b64url(from)}`;
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.searchParams.set('client_id', env.GOOGLE_CLIENT_ID!);
    u.searchParams.set('redirect_uri', googleRedirectUri(env, request));
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('scope', 'openid email profile');
    u.searchParams.set('state', state);
    u.searchParams.set('prompt', 'select_account');
    return redirect(u.toString(), { 'Set-Cookie': stateCookie(state, request) });
  }

  if ((path === '/api/auth/google/callback' || path === '/api/auth/callback/google') && request.method === 'GET') {
    if (!googleConfigured(env)) return err('Google sign-in is not configured.', 503);
    const appOrigin = originOfState(url.searchParams.get('state') || '') || appBase(env, request);
    const back = (reason?: string) => redirect(new URL(`/?auth=${encodeURIComponent(reason || 'ok')}`, appOrigin).toString());
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const saved = stateFromRequest(request);
    if (url.searchParams.get('error')) return back('denied');
    if (!code || !state || !saved || state !== saved) return back('state');
    try {
      const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!,
          redirect_uri: googleRedirectUri(env, request), grant_type: 'authorization_code',
        }),
      });
      if (!res.ok) throw new Error(`token_${res.status}`);
      const body: any = await res.json();
      const part = String(body.id_token || '').split('.')[1];
      if (!part) throw new Error('no_id_token');
      const claims = JSON.parse(dec.decode(Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
      if (claims.aud !== env.GOOGLE_CLIENT_ID) throw new Error('bad_aud');
      const name = String(claims.name || [claims.given_name, claims.family_name].filter(Boolean).join(' ') || '').trim();
      const user = await upsertUserBy(env, 'google', String(claims.sub), name, String(claims.email || '').toLowerCase());
      const token = await openLoginSession(env, user.id);
      return redirect(new URL(`/?auth=ok&token=${encodeURIComponent(token)}`, appOrigin).toString(), { 'Set-Cookie': clearStateCookie() });
    } catch {
      return back('exchange');
    }
  }

  /* ── KakaoTalk OAuth 2.0 ── */
  if (path === '/api/auth/kakao' && request.method === 'GET') {
    if (!kakaoConfigured(env)) return err('Kakao sign-in is not configured on this server.', 503, 'kakao_not_configured');
    const from = originOfState(`x.${b64url(url.searchParams.get('from') || '')}`) || appBase(env, request);
    const nonce = crypto.randomUUID().replace(/-/g, '');
    const state = `${nonce}.${b64url(from)}`;
    const u = new URL('https://kauth.kakao.com/oauth/authorize');
    u.searchParams.set('client_id', kakaoClientId(env));
    u.searchParams.set('redirect_uri', kakaoRedirectUri(env, request));
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('scope', 'profile_nickname profile_image');
    u.searchParams.set('state', state);
    return redirect(u.toString(), { 'Set-Cookie': stateCookie(state, request) });
  }

  if (path === '/api/auth/kakao/callback' && request.method === 'GET') {
    if (!kakaoConfigured(env)) return err('Kakao sign-in is not configured.', 503);
    const appOrigin = originOfState(url.searchParams.get('state') || '') || appBase(env, request);
    const back = (reason?: string) => redirect(new URL(`/?auth=${encodeURIComponent(reason || 'ok')}`, appOrigin).toString());
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    const saved = stateFromRequest(request);
    if (url.searchParams.get('error')) return back('denied');
    if (!code || !state || !saved || state !== saved) return back('state');
    try {
      const res = await fetch('https://kauth.kakao.com/oauth/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: new URLSearchParams({
          grant_type: 'authorization_code', client_id: kakaoClientId(env), client_secret: env.KAKAO_CLIENT_SECRET!,
          redirect_uri: kakaoRedirectUri(env, request), code,
        }),
      });
      if (!res.ok) throw new Error(`kakao_token_${res.status}`);
      const body: any = await res.json();
      if (!body.access_token) throw new Error('kakao_no_token');
      const meRes = await fetch('https://kapi.kakao.com/v2/user/me', {
        headers: { Authorization: `Bearer ${body.access_token}`, 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
      });
      if (!meRes.ok) throw new Error('kakao_me');
      const p: any = await meRes.json();
      const id = p?.id != null ? String(p.id) : '';
      if (!id) throw new Error('kakao_no_id');
      const prof = p.kakao_account?.profile ?? p.properties ?? {};
      const name = String(prof.nickname ?? p.properties?.nickname ?? '').trim();
      const user = await upsertUserBy(env, 'kakao', id, name);
      const token = await openLoginSession(env, user.id);
      return redirect(new URL(`/?auth=ok&token=${encodeURIComponent(token)}`, appOrigin).toString(), { 'Set-Cookie': clearStateCookie() });
    } catch {
      return back('exchange');
    }
  }

  /* ── 1-tap native Telegram app sign-in ── */
  if (path === '/api/auth/telegram-init' && (request.method === 'POST' || request.method === 'GET')) {
    if (!env.TELEGRAM_BOT_TOKEN) return json({ ok: false, code: 'telegram_not_configured', message: 'Telegram sign-in is not configured on this server.' });
    await env.DB.prepare('DELETE FROM telegram_login_codes WHERE created_at < ?1').bind(nowMs() - TELEGRAM_LOGIN_TTL_MS).run().catch(() => undefined);
    const code = `login_${randomToken(18).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
    await env.DB.prepare('INSERT INTO telegram_login_codes (code, status, user_id, session_token, created_at) VALUES (?1,?2,NULL,NULL,?3)')
      .bind(code, 'pending', nowMs()).run();
    return json({ ok: true, code, deepLink: `https://t.me/${telegramBotUsername(env)}?start=${code}`, botUsername: telegramBotUsername(env), expiresInMs: TELEGRAM_LOGIN_TTL_MS });
  }

  if (path === '/api/auth/telegram-poll' && request.method === 'GET') {
    const code = String(url.searchParams.get('code') || '').slice(0, 80);
    const taken = await telegramLoginTake(env, code);
    if (taken.status !== 'done') return json({ ok: true, status: taken.status });
    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(taken.userId).first();
    if (!user) return json({ ok: true, status: 'expired' });
    const ops = await latestOpsSessionForUser(env, user.id);
    return json({
      ok: true, status: 'done', token: taken.token, user: publicUser(user),
      state: ops ? await buildState(env, ops) : null,
    });
  }

  /* ── session check / logout ── */
  if (path === '/api/auth/me' && request.method === 'GET') {
    const user = await authUser(env, request);
    if (!user) return err('unauthorized', 401, 'no_user');
    const ops = await latestOpsSessionForUser(env, user.id);
    return json({ ok: true, user: publicUser(user), state: ops ? await buildState(env, ops) : null });
  }

  if (path === '/api/auth/logout' && request.method === 'POST') {
    const h = request.headers.get('Authorization') || '';
    const raw = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : (request.headers.get('x-np-auth') || '').trim();
    if (raw) await env.DB.prepare('DELETE FROM user_sessions WHERE token_hash = ?1').bind(await sha256Hex(raw)).run();
    return json({ ok: true });
  }

  return null;
}

// ── Telegram bot ──────────────────────────────────────────────────────────────
type KbButton = { text: string; callback_data?: string; url?: string };
type Keyboard = { inline_keyboard: KbButton[][] };

async function telegramApi(env: Env, method: string, payload: Record<string, unknown>): Promise<any> {
  if (!env.TELEGRAM_BOT_TOKEN) return { ok: false, error: 'no_token' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    });
    return await res.json().catch(() => ({ ok: false }));
  } catch (e) {
    return { ok: false, error: String(e).slice(0, 120) };
  }
}

async function telegramSend(env: Env, chatId: string, text: string, keyboard?: Keyboard): Promise<boolean> {
  if (!chatId || !env.TELEGRAM_BOT_TOKEN) return false;
  const res = await telegramApi(env, 'sendMessage', {
    chat_id: chatId, text: text.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
  return Boolean(res?.ok);
}

const escHtml = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function telegramLoginTake(env: Env, rawCode: string): Promise<{ status: 'pending' | 'expired' } | { status: 'done'; userId: string; token: string }> {
  const code = String(rawCode || '').slice(0, 80);
  if (!code.startsWith('login_')) return { status: 'expired' };
  const read = () => env.DB.prepare('SELECT status, user_id, session_token, created_at, claimed_at FROM telegram_login_codes WHERE code = ?1').bind(code).first().catch(() => null);
  let row: any = await read();
  if (!row) return { status: 'expired' };
  const now = nowMs();
  if (Number(row.created_at) < now - TELEGRAM_LOGIN_TTL_MS) {
    await env.DB.prepare('DELETE FROM telegram_login_codes WHERE code = ?1').bind(code).run().catch(() => undefined);
    return { status: 'expired' };
  }
  if (String(row.status) === 'done') {
    const claim = await env.DB.prepare("UPDATE telegram_login_codes SET status = 'claimed', claimed_at = ?2 WHERE code = ?1 AND status = 'done'").bind(code, now).run().catch(() => null);
    const changed = Number((claim as any)?.meta?.changes ?? (claim as any)?.changes ?? 0);
    row = await read();
    if (!row) return { status: 'expired' };
    if (changed !== 1 && String(row.status) !== 'claimed') return { status: 'pending' };
  }
  if (String(row.status) === 'claimed') {
    const claimedAt = Number(row.claimed_at || 0);
    if (claimedAt && now - claimedAt <= TELEGRAM_LOGIN_GRACE_MS && row.session_token && row.user_id) {
      return { status: 'done', userId: String(row.user_id), token: String(row.session_token) };
    }
    if (claimedAt && now - claimedAt > TELEGRAM_LOGIN_GRACE_MS) {
      await env.DB.prepare('DELETE FROM telegram_login_codes WHERE code = ?1').bind(code).run().catch(() => undefined);
    }
    return { status: 'expired' };
  }
  return { status: 'pending' };
}

async function completeTelegramLogin(env: Env, code: string, message: any): Promise<boolean> {
  const chatId = message?.chat?.id !== undefined ? String(message.chat.id) : '';
  const from = message?.from ?? {};
  const tgId = from?.id !== undefined ? String(from.id) : '';
  if (!chatId || !tgId) return false;
  const row = await env.DB.prepare('SELECT status, created_at FROM telegram_login_codes WHERE code = ?1').bind(code).first().catch(() => null);
  if (!row || String(row.status) !== 'pending') return false;
  if (Number(row.created_at) < nowMs() - TELEGRAM_LOGIN_TTL_MS) return false;
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || '';
  const user = await upsertUserBy(env, 'telegram', tgId, name);
  await env.DB.prepare('UPDATE users SET telegram_chat_id = ?1 WHERE id = ?2').bind(chatId, user.id).run();
  const token = await openLoginSession(env, user.id);
  await env.DB.prepare("UPDATE telegram_login_codes SET status = 'done', user_id = ?2, session_token = ?3 WHERE code = ?1 AND status = 'pending'")
    .bind(code, user.id, token).run();
  // Link the user's latest operational session so push messages can reach this chat.
  const ops = await latestOpsSessionForUser(env, user.id);
  if (ops) await env.DB.prepare('UPDATE sessions SET telegram_chat_id = COALESCE(telegram_chat_id, ?1) WHERE id = ?2').bind(chatId, ops.id).run();
  const appUrl = `${env.APP_BASE_URL || CANONICAL_ORIGIN}/?tg_login=${encodeURIComponent(code)}`;
  await telegramSend(env, chatId, '✅ <b>NightOps</b> — kirish tasdiqlandi.\n\nEndi shu bot orqali:\n/today — keyingi mashina\n/done — mashinani bajarildi qilish\n/cars 4483 — mashina xotirasi', {
    inline_keyboard: [[{ text: '🚀 NightOps ni ochish', url: appUrl }]],
  });
  return true;
}

async function workerContextForChat(env: Env, chatId: string): Promise<{ sess: any; shift: any; jobs: Job[]; building: BuildingMap | null } | null> {
  const sess = await env.DB.prepare("SELECT * FROM sessions WHERE telegram_chat_id = ? ORDER BY last_seen_at DESC, created_at DESC LIMIT 1").bind(chatId).first();
  if (!sess) return null;
  const shift = await latestShiftFor(env, sess.company_id, sess.building_slug);
  let jobs: Job[] = [];
  if (shift) {
    const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
      .bind(shift.id, sess.company_id, sess.building_slug).all();
    jobs = (jr.results || []).map(rowToJob);
  }
  const building = await getBuilding(env, sess.building_slug);
  return { sess, shift, jobs, building };
}

function nextJobOf(jobs: Job[]): Job | null {
  return jobs.find((j) => j.status === 'in_progress') || jobs.find((j) => j.status === 'queued') || null;
}

function jobTelegramText(env: Env, job: Job, jobs: Job[], vehicle?: any): string {
  void env;
  const remaining = jobs.filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find').length;
  const tags = job.tags.map((t) => `${TAG_DEFS[t]?.ko || t} · ${TAG_DEFS[t]?.uz || ''}`).join('\n');
  const lines = [
    `🎯 <b>${escHtml(job.floor_code)} · ${escHtml(job.pillar_code)}</b>  —  <b>${escHtml(job.plate || '—')}</b>`,
    vehicle ? `🚗 ${escHtml([vehicle.model, vehicle.color].filter(Boolean).join(' · '))}` : (job.model_text ? `🚗 ${escHtml(job.model_text)}` : ''),
    job.note_original ? `📝 ${escHtml(job.note_original)}` : '',
    tags ? `⚠️ ${escHtml(tags)}` : '',
    `📊 ${jobs.filter((j) => j.status === 'done').length} / ${jobs.length} bajarildi · ${remaining} ta qoldi`,
  ].filter(Boolean);
  return lines.join('\n');
}

async function sendTodayToChat(env: Env, chatId: string): Promise<void> {
  const ctx = await workerContextForChat(env, chatId);
  if (!ctx || !ctx.shift) {
    await telegramSend(env, chatId, "Bugun hali topshiriq yo'q. Menejer topshiriq yuborishini kuting.");
    return;
  }
  const next = nextJobOf(ctx.jobs);
  if (!next) {
    await telegramSend(env, chatId, `🎉 Barcha mashinalar bajarildi (${ctx.jobs.length}/${ctx.jobs.length}).`);
    return;
  }
  const key = next.plate_key || (next.plate || '').replace(/[^0-9]/g, '');
  const v = key ? await env.DB.prepare('SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? AND plate_key = ?').bind(ctx.sess.company_id, ctx.sess.building_slug, key).first() : null;
  const text = jobTelegramText(env, next, ctx.jobs, v);
  const kb: Keyboard = {
    inline_keyboard: [
      [{ text: '✅ Bajarildi', callback_data: `done:${next.id}` }, { text: '🔄 Yangilash', callback_data: 'today' }],
      [{ text: '🚀 NightOps ilovasi', url: env.APP_BASE_URL || CANONICAL_ORIGIN }],
    ],
  };
  await telegramSend(env, chatId, text, kb);
}

async function markJobDone(env: Env, jobId: string, sess: { company_id: string; building_slug: string }): Promise<Job | null> {
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(jobId, sess.company_id, sess.building_slug).first();
  if (!job) return null;
  if (job.status === 'done') return rowToJob(job);
  const now = nowMs();
  const started = job.started_at || now;
  const dur = Math.max(1, Math.round((now - started) / 1000));
  await env.DB.prepare("UPDATE jobs SET status = 'done', started_at = ?, done_at = ?, duration_sec = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?")
    .bind(started, now, dur, now, jobId, sess.company_id, sess.building_slug).run();
  await enrichVehicle(env, job, now);
  return rowToJob({ ...job, status: 'done', started_at: started, done_at: now, duration_sec: dur });
}

async function handleCarsCommand(env: Env, chatId: string, args: string): Promise<void> {
  const digits = args.replace(/[^0-9]/g, '');
  if (!digits) {
    await telegramSend(env, chatId, 'Mashina xotirasi: <code>/cars 4483</code>\nMasalan: /cars 4483');
    return;
  }
  const chat = await env.DB.prepare('SELECT company_id, building_slug FROM sessions WHERE telegram_chat_id = ? ORDER BY created_at DESC LIMIT 1').bind(chatId).first();
  if (!chat) { await telegramSend(env, chatId, 'Avval NightOps ilovasida Telegramni ulang.'); return; }
  const v = await env.DB.prepare('SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? AND plate_key = ?').bind(chat.company_id, chat.building_slug, digits).first();
  if (!v) { await telegramSend(env, chatId, `🔍 <b>${escHtml(digits)}</b> — mashina xotirasida topilmadi.`); return; }
  const m = rowToVehicle(v);
  const lines = [
    `🚗 <b>${escHtml(m.plate_display)}</b>`,
    m.model || m.color ? `${escHtml([m.model, m.color].filter(Boolean).join(' · '))}` : '',
    m.notes ? `📍 ${escHtml(m.notes)}` : '',
    m.scratch_notes?.length ? `⚠️ ${escHtml(m.scratch_notes.slice(-2).join(' · '))}` : '',
    m.last_floor_code ? `🏢 Oxirgi joy: ${escHtml(m.last_floor_code)} ${escHtml(m.last_pillar_code || '')}` : '',
    `🔁 ${m.seen_count || 0} marta yuvilgan`,
  ].filter(Boolean);
  await telegramSend(env, chatId, lines.join('\n'));
}

async function handleTelegramWebhook(env: Env, request: Request): Promise<Response> {
  if (!env.TELEGRAM_BOT_TOKEN) return json({ ok: true, skipped: 'no_bot_token' });
  let update: any = {};
  try { update = await request.json(); } catch { return json({ ok: true }); }

  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = String(cb.message?.chat?.id ?? cb.from?.id ?? '');
    const data = String(cb.data || '');
    await telegramApi(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: data.startsWith('done:') ? '✅ Bajarildi' : '' });
    if (data.startsWith('done:') && chatId) {
      const jobId = data.slice(5);
      // Tenant isolation: the callback may only complete a job inside this chat's own (company, building).
      const ctx = await workerContextForChat(env, chatId);
      const job = ctx ? await markJobDone(env, jobId, ctx.sess) : null;
      if (job) await telegramSend(env, chatId, `✅ <b>${escHtml(job.floor_code)} · ${escHtml(job.pillar_code)} ${escHtml(job.plate || '')}</b> — bajarildi.`);
      await sendTodayToChat(env, chatId);
    } else if (data === 'today' && chatId) {
      await sendTodayToChat(env, chatId);
    }
    return json({ ok: true });
  }

  const message = update.message;
  if (!message?.chat?.id) return json({ ok: true });
  const chatId = String(message.chat.id);
  const text = String(message.text || '').trim();
  const fromName = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ') || message.from?.username || '';

  if (text.startsWith('/start')) {
    const payload = text.split(/\s+/)[1] || '';
    if (payload.startsWith('login_')) {
      const ok = await completeTelegramLogin(env, payload, message);
      if (!ok) await telegramSend(env, chatId, "⚠️ Kirish kodi eskirgan yoki ishlatilgan. Ilovada «Telegram bilan kirish» ni qayta bosing.");
      return json({ ok: true });
    }
    if (payload.startsWith('link_')) {
      const token = payload.slice(5);
      const sess = await env.DB.prepare('SELECT * FROM sessions WHERE telegram_link_token = ? LIMIT 1').bind(token).first();
      if (sess) {
        await env.DB.prepare('UPDATE sessions SET telegram_chat_id = ? WHERE id = ?').bind(chatId, sess.id).run();
        if (sess.user_id) await env.DB.prepare('UPDATE users SET telegram_chat_id = ? WHERE id = ?').bind(chatId, sess.user_id).run();
        await telegramSend(env, chatId, `✅ <b>NightOps</b> ulandi!\n\nBuyruqlar:\n/today — keyingi mashina\n/done — hozirgi mashinani bajarildi qilish\n/cars 4483 — mashina xotirasi`, {
          inline_keyboard: [[{ text: '🎯 Bugungi ish', callback_data: 'today' }]],
        });
      } else {
        await telegramSend(env, chatId, "⚠️ Ulanish havolasi eskirgan. Ilovadagi «Telegramni ulash» tugmasini qayta bosing.");
      }
      return json({ ok: true });
    }
    await telegramSend(env, chatId, `🌙 <b>NightOps</b> botiga xush kelibsiz${fromName ? ', ' + escHtml(fromName) : ''}!\n\nBuyruqlar:\n/today — keyingi mashina va qolganlar soni\n/done — hozirgi mashinani bajarildi qilish\n/cars 4483 — mashina xotirasi`, {
      inline_keyboard: [[{ text: '🎯 Bugungi ish', callback_data: 'today' }], [{ text: '🚀 NightOps ni ochish', url: env.APP_BASE_URL || CANONICAL_ORIGIN }]],
    });
    return json({ ok: true });
  }

  if (text.startsWith('/today')) { await sendTodayToChat(env, chatId); return json({ ok: true }); }

  if (text.startsWith('/done')) {
    const ctx = await workerContextForChat(env, chatId);
    if (!ctx || !ctx.shift) { await telegramSend(env, chatId, "Topshiriq topilmadi."); return json({ ok: true }); }
    const next = nextJobOf(ctx.jobs);
    if (!next) { await telegramSend(env, chatId, 'Barcha mashinalar allaqachon bajarilgan ✅'); return json({ ok: true }); }
    const job = await markJobDone(env, next.id, ctx.sess);
    if (job) await telegramSend(env, chatId, `✅ <b>${escHtml(job.floor_code)} · ${escHtml(job.pillar_code)} ${escHtml(job.plate || '')}</b> — bajarildi.`);
    await sendTodayToChat(env, chatId);
    return json({ ok: true });
  }

  if (text.startsWith('/cars')) { await handleCarsCommand(env, chatId, text.slice(5).trim()); return json({ ok: true }); }

  if (text && !text.startsWith('/')) {
    const ctx = await workerContextForChat(env, chatId);
    if (ctx && ctx.sess) {
      await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, read_by_worker, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid('ms'), ctx.shift?.id ?? null, ctx.sess.company_id, ctx.sess.building_slug, null, 'worker', ctx.sess.name || fromName || 'Ishchi',
          text.slice(0, 500), hasHangul(text) ? 'ko' : 'uz', '{}', 'chat', nowMs(), null, 0, ctx.sess.id).run();
      // Push to any manager chat linked? Managers read it in Live tab.
      await telegramSend(env, chatId, '📨 Xabaringiz menejerga yuborildi. /today — keyingi mashina.');
    } else {
      await telegramSend(env, chatId, 'Avval ilovada Telegramni ulang yoki /start buyrug\'ini bosing.');
    }
    return json({ ok: true });
  }

  await telegramSend(env, chatId, 'Buyruqlar: /today /done /cars 4483');
  return json({ ok: true });
}

async function pushTelegramToSessions(env: Env, sessionIds: string[], text: string, jobId?: string | null): Promise<number> {
  if (!env.TELEGRAM_BOT_TOKEN) return 0;
  let sent = 0;
  for (const sid of sessionIds) {
    const s = await env.DB.prepare('SELECT telegram_chat_id, notify_telegram FROM sessions WHERE id = ?').bind(sid).first();
    if (!s?.telegram_chat_id || Number(s.notify_telegram ?? 1) === 0) continue;
    const kb: Keyboard = {
      inline_keyboard: [
        jobId ? [{ text: '✅ Bajarildi', callback_data: `done:${jobId}` }, { text: '🎯 Bugungi ish', callback_data: 'today' }] : [{ text: '🎯 Bugungi ish', callback_data: 'today' }],
        [{ text: '🚀 NightOps ilovasi', url: env.APP_BASE_URL || CANONICAL_ORIGIN }],
      ],
    };
    if (await telegramSend(env, String(s.telegram_chat_id), text, kb)) sent++;
  }
  return sent;
}

// ── onboarding ────────────────────────────────────────────────────────────────
async function handleOnboard(env: Env, request: Request): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const role = body.role === 'manager' ? 'manager' : 'worker';
  const name = String(body.name || 'Crew').trim().slice(0, 40) || 'Crew';
  const lang: Lang = body.lang === 'ko' ? 'ko' : 'uz';
  const demo = !!body.demo;
  if (demo) return handleDemoOnboard(env, role, name, lang);

  const auth = body.auth_token ? await authUser(env, new Request('https://x/', { headers: { Authorization: `Bearer ${body.auth_token}` } })) : null;

  const companyName = String(body.company?.name || '').trim().slice(0, 60);
  const presetKey = String(body.company?.presetKey || '').trim();
  const preset = COMPANY_PRESETS.find((c) => c.key === presetKey);
  const coId = uid('co');
  const coName = companyName || preset?.name || 'My Wash Crew';
  const coNameKo = preset && !companyName ? preset.name_ko : coName;
  await env.DB.prepare('INSERT INTO companies (id, name, name_ko, preset_key, is_preset, plan, settings_json, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(coId, preset && !companyName ? preset.name : coName, coNameKo, presetKey || null, preset ? 1 : 0, 'pilot', '{}', nowMs()).run();

  const building = await ensureBuilding(env, body.building || {}, coId);
  if (!building) return err('building not found', 404, 'building_not_found');
  await linkCompanyBuilding(env, coId, building.slug);
  await generateInviteCode(env, coId, building.slug, 'worker', building.slug.split('-').map((s) => s[0]).join('') || 'NOP');

  const sessId = uid('se');
  const token = uid('tk') + uid('');
  await env.DB.prepare('INSERT INTO sessions (id, token, company_id, building_slug, role, name, lang, demo, last_seen_at, created_at, user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(sessId, token, coId, building.slug, role, name, lang, 0, nowMs(), nowMs(), auth?.id ?? null).run();
  const sess = await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(sessId).first();
  return json(await buildState(env, sess));
}

async function handleDemoOnboard(env: Env, role: string, name: string, lang: Lang): Promise<Response> {
  const coId = uid('co_demo');
  const building = await ensureBuilding(env, { slug: 'haeundae-zenith' }, coId);
  if (!building) return err('catalog missing', 500);
  await env.DB.prepare('INSERT INTO companies (id, name, name_ko, preset_key, is_preset, plan, settings_json, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(coId, 'NightOps Demo Crew', 'NightOps 데모팀', 'demo', 0, 'pilot', '{}', nowMs()).run();
  await linkCompanyBuilding(env, coId, building.slug);
  await generateInviteCode(env, coId, building.slug, 'worker', 'ZEN');

  const sessId = uid('se');
  const token = uid('tk') + uid('');
  await env.DB.prepare('INSERT INTO sessions (id, token, company_id, building_slug, role, name, lang, demo, last_seen_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(sessId, token, coId, building.slug, role, name, lang, 1, nowMs(), nowMs()).run();
  const sess = await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(sessId).first();

  const parsed = parseDispatch(SAMPLE_DISPATCH, {
    floorAlias: building.floor_alias, floorOrder: building.floor_order,
    zones: building.floors[0]?.zones.map((z) => z.code),
  });
  const shiftId = uid('sh');
  const now = nowMs();
  const startsAt = now - 35 * 60 * 1000;
  const endsAt = startsAt + 6 * 3600 * 1000;
  await env.DB.prepare('INSERT INTO shifts (id, company_id, building_slug, date, starts_at, ends_at, status, raw_dispatch_text, floor_order_json, shift_message, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(shiftId, coId, building.slug, todayKST(), startsAt, endsAt, 'dispatched', redactPlates(SAMPLE_DISPATCH), JSON.stringify(building.floor_order), '', now, now).run();
  await insertParsedJobs(env, coId, building, sess, shiftId, parsed.jobs, 'demo', { applyRoute: true });

  const demoVehicles = [
    { key: '4483', display: '4483', model: 'BMW 5', color: '검은색', notes: '엘리베이터 옆 · 뒤 범퍼 미세 기스', scratch: ['2026-12-10 뒤 범퍼 기스'], floor: 'B5', pillar: 'A04' },
    { key: '7000', display: '7000', model: 'Grandeur', color: '흰색', notes: '램프 입구 근처', scratch: [], floor: 'B5', pillar: 'B19' },
    { key: '3824', display: '3824', model: 'Kia K5', color: '회색', notes: '기둥 옆 · 공간 좁음', scratch: [], floor: 'B5', pillar: 'A04' },
  ];
  for (const v of demoVehicles) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO vehicles (id, company_id, building_slug, plate_key, plate_display, model, color, notes, scratch_notes_json, last_floor_code, last_pillar_code, last_washed_at, seen_count, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(uid('vh'), coId, building.slug, v.key, v.display, v.model, v.color, v.notes, JSON.stringify(v.scratch), v.floor, v.pillar, now - 3 * 86400000, 4, now, now).run();
  }

  // Demo: one manager message + one new-car drop already sitting in the inbox
  const seedMsg = async (kind: string, ko: string, uz: string, jobId: string | null) => {
    await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, read_by_worker, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('ms'), shiftId, coId, building.slug, jobId, 'manager', '팀장님', ko, 'ko', JSON.stringify({ ko, uz }), kind, now - 60_000, sessId, 0, sessId).run();
  };
  await seedMsg('drop', '5층 D12 9090 기스주의 — 천천히 작업해 주세요', "5-qavat D12 9090 — tirnalish xavfi, sekin ishlang", null);

  const demoState = await buildState(env, sess);
  return json(demoState);
}

async function insertParsedJobs(
  env: Env, companyId: string, building: BuildingMap, sess: any, shiftId: string,
  parsed: ParsedJob[], source: string, opts: { applyRoute?: boolean; startAfter?: number; workerStartId?: string | null } = {},
) {
  const now = nowMs();
  let jobs: Job[] = parsed.map((p, idx) => ({
    id: uid('jb'), shift_id: shiftId, company_id: companyId, building_id: building.slug,
    floor_code: p.floor, pillar_code: p.pillar,
    plate: p.plate != null ? plateLast4(p.plate) : null,
    plate_key: p.plate_key != null ? plateLast4(p.plate_key) : null,
    model_text: p.model_text, tags: p.tags, note_original: p.note_original,
    route_order: (opts.startAfter ?? 0) + idx + 1, status: 'queued', source: source as any,
    raw_line: p.raw_line ? redactPlates(p.raw_line) : p.raw_line,
    needs_review: p.needs_review, confidence: p.confidence,
    assigned_worker_id: opts.workerStartId ?? sess?.id ?? null, assigned_name: opts.workerStartId ? null : sess?.name ?? null,
    client_uuid: uid('cu'), created_at: now, updated_at: now,
  }));
  if (opts.applyRoute) {
    const res = optimizeRoute({
      jobs, floorOrder: building.floor_order ?? building.floors.map((f) => f.code).reverse(),
      zonesByFloor: zonesByFloor(building), serpentine: true,
      workerStart: null, startFromMyFloor: false,
    });
    const byId = new Map(res.ordered.map((o) => [o.job.id, o]));
    jobs = jobs.map((j) => {
      const r = byId.get(j.id);
      return r ? { ...j, route_order: (opts.startAfter ?? 0) + r.route_order, route_section: r.route_section, walk_seconds_est: r.walk_seconds_est } : j;
    }).sort((a, b) => a.route_order - b.route_order);
  }
  for (const j of jobs) await upsertJobFull(env, j);
  return jobs;
}

async function upsertJobFull(env: Env, j: Job) {
  // PIPA: plates are stored as last-4 only, and raw lines never keep a full plate.
  const plate = j.plate != null && j.plate !== '' ? plateLast4(String(j.plate)) : null;
  const plateKey = j.plate_key != null && j.plate_key !== '' ? plateLast4(String(j.plate_key)) : null;
  const rawLine = j.raw_line ? redactPlates(j.raw_line) : null;
  await env.DB.prepare(
    `INSERT INTO jobs (id, shift_id, company_id, building_slug, floor_code, pillar_code, plate, plate_key, model_text,
      tags_json, note_original, note_translated_json, assigned_worker_id, assigned_name, route_order, route_section,
      walk_seconds_est, status, source, raw_line, needs_review, confidence, started_at, done_at, duration_sec,
      skip_reason, issue_note, manager_reply, photo_count, client_uuid, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET
       floor_code=excluded.floor_code, pillar_code=excluded.pillar_code,
       plate=COALESCE(excluded.plate, jobs.plate), plate_key=COALESCE(excluded.plate_key, jobs.plate_key),
       model_text=COALESCE(excluded.model_text, jobs.model_text),
       tags_json=excluded.tags_json, note_original=COALESCE(excluded.note_original, jobs.note_original),
       route_order=excluded.route_order, route_section=excluded.route_section,
       walk_seconds_est=excluded.walk_seconds_est,
       assigned_worker_id=COALESCE(jobs.assigned_worker_id, excluded.assigned_worker_id),
       assigned_name=COALESCE(jobs.assigned_name, excluded.assigned_name),
       updated_at=excluded.updated_at
     WHERE jobs.company_id = excluded.company_id AND jobs.building_slug = excluded.building_slug`,
  ).bind(
    j.id, j.shift_id, j.company_id ?? '', j.building_id ?? '', j.floor_code, j.pillar_code, plate,
    plateKey, j.model_text ?? null, JSON.stringify(j.tags || []), j.note_original ?? null,
    JSON.stringify(j.note_translated || {}), j.assigned_worker_id ?? null, j.assigned_name ?? null,
    j.route_order, j.route_section ?? null, j.walk_seconds_est ?? 0, j.status || 'queued', j.source || 'dispatch_parse',
    rawLine, j.needs_review ? 1 : 0, j.confidence ?? null, j.started_at ?? null, j.done_at ?? null,
    j.duration_sec ?? null, j.skip_reason ?? null, j.issue_note ?? null, j.manager_reply ?? null,
    j.photo_count ?? 0, j.client_uuid ?? uid('cu'), j.created_at ?? nowMs(), j.updated_at ?? nowMs(),
  ).run();
}

async function handleJoin(env: Env, request: Request): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const code = String(body.code || '').trim().toUpperCase();
  const name = String(body.name || 'Crew').trim().slice(0, 40) || 'Crew';
  const lang: Lang = body.lang === 'ko' ? 'ko' : 'uz';
  if (!code) return err('code required', 400, 'invalid_code');
  const inv = await env.DB.prepare('SELECT * FROM invite_codes WHERE code = ? AND revoked_at IS NULL').bind(code).first();
  if (!inv) return err('Invite code not found', 404, 'invalid_code');
  const sessId = uid('se');
  const token = uid('tk') + uid('');
  await env.DB.prepare('INSERT INTO sessions (id, token, company_id, building_slug, role, name, lang, demo, last_seen_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(sessId, token, inv.company_id, inv.building_slug, inv.role || 'worker', name, lang, 0, nowMs(), nowMs()).run();
  const sess = await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(sessId).first();
  return json(await buildState(env, sess));
}

// ── sync ──────────────────────────────────────────────────────────────────────
const JOB_PATCH_FIELDS = new Set([
  'status', 'started_at', 'done_at', 'duration_sec', 'skip_reason', 'issue_note', 'manager_reply',
  'route_order', 'route_section', 'walk_seconds_est', 'photo_count', 'assigned_worker_id', 'assigned_name',
]);

async function handleSync(env: Env, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const ops: any[] = Array.isArray(body.ops) ? body.ops : [];
  let processed = 0;
  for (const op of ops) {
    if (!op?.client_uuid || !op?.entity) continue;
    const seen = await env.DB.prepare('SELECT client_uuid FROM op_log WHERE client_uuid = ?').bind(op.client_uuid).first();
    if (seen) { processed++; continue; }
    try {
      switch (op.entity) {
        case 'job_event': await applyJobEvent(env, sess, op.payload || {}); break;
        case 'shift_save': await applyShiftSave(env, sess, op.payload || {}); break;
        case 'job_upsert': await applyJobUpsert(env, sess, op.payload || {}); break;
        case 'vehicle_save': await applyVehicleSave(env, sess, op.payload || {}); break;
        case 'vehicle_note': await applyVehicleNote(env, sess, op.payload || {}); break;
        case 'message': await applyMessage(env, sess, op.payload || {}); break;
        case 'photo_meta': await applyPhotoMeta(env, sess, op.payload || {}); break;
        case 'calibration': await applyCalibration(env, sess, op.payload || {}); break;
        default: break;
      }
    } catch {
      await env.DB.prepare('INSERT OR IGNORE INTO op_log (client_uuid, session_id, entity, received_at, status) VALUES (?,?,?,?,?)')
        .bind(op.client_uuid, sess.id, op.entity, nowMs(), 'error').run();
      continue;
    }
    await env.DB.prepare('INSERT OR IGNORE INTO op_log (client_uuid, session_id, entity, received_at, status) VALUES (?,?,?,?,?)')
      .bind(op.client_uuid, sess.id, op.entity, nowMs(), 'ok').run();
    processed++;
  }
  return json({ ok: true, processed, server_time: nowMs() });
}

async function applyJobEvent(env: Env, sess: any, payload: any) {
  const jobId = payload.job_id;
  if (!jobId) return;
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(jobId, sess.company_id, sess.building_slug).first();
  if (!job) return;
  // Zero out a worker's view of jobs assigned to a colleague (per-worker order isolation).
  if (sess.role !== 'manager' && !sess.demo && job.assigned_worker_id && job.assigned_worker_id !== sess.id) return;
  const patch = payload.patch || {};
  const sets: string[] = [];
  const vals: any[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!JOB_PATCH_FIELDS.has(k) || k === 'updated_at') continue;
    sets.push(`${k} = ?`);
    vals.push(v === undefined ? null : v);
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    vals.push(nowMs());
    await env.DB.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ? AND company_id = ? AND building_slug = ?`)
      .bind(...vals, jobId, sess.company_id, sess.building_slug).run();
  }
  if (patch.status === 'done') await enrichVehicle(env, job, patch.done_at ?? nowMs());
  const msg = payload.message;
  if (msg?.original_text) {
    await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('ms'), job.shift_id, sess.company_id, job.building_slug, jobId, sess.role, sess.name,
        String(msg.original_text).slice(0, 500), msg.original_lang || 'ko', '{}', msg.kind || 'chat', nowMs(), sess.id).run();
  }
}

async function enrichVehicle(env: Env, job: any, doneAt: number) {
  const key = job.plate_key || (job.plate || '').replace(/[^0-9]/g, '');
  if (!key) return;
  const existing = await env.DB.prepare('SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? AND plate_key = ?')
    .bind(job.company_id, job.building_slug, key).first();
  if (existing) {
    await env.DB.prepare('UPDATE vehicles SET last_floor_code = ?, last_pillar_code = ?, last_washed_at = ?, seen_count = seen_count + 1, updated_at = ? WHERE id = ?')
      .bind(job.floor_code, job.pillar_code, doneAt, nowMs(), existing.id).run();
  } else {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO vehicles (id, company_id, building_slug, plate_key, plate_display, model, color, notes, scratch_notes_json, last_floor_code, last_pillar_code, last_washed_at, seen_count, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(uid('vh'), job.company_id, job.building_slug, key, job.plate || key, job.model_text || '', '',
      '', '[]', job.floor_code, job.pillar_code, doneAt, 1, nowMs(), nowMs()).run();
  }
}

async function applyShiftSave(env: Env, sess: any, payload: any) {
  const sh: any = payload.shift;
  if (!sh?.id) return;
  if (sh.company_id && sh.company_id !== sess.company_id) return;
  const companyId = sess.company_id;
  // Tenant isolation: sync can only write into the session's own (company, building) scope.
  const buildingSlug = sess.building_slug;
  if (sh.building_id && sh.building_id !== buildingSlug) return;
  const existingShift = await env.DB.prepare('SELECT * FROM shifts WHERE id = ?').bind(sh.id).first();
  if (existingShift && (existingShift.company_id !== companyId || existingShift.building_slug !== buildingSlug)) return;
  const rawText = sh.raw_dispatch_text ? redactPlates(String(sh.raw_dispatch_text)) : null;
  if (existingShift) {
    await env.DB.prepare('UPDATE shifts SET status = ?, shift_message = COALESCE(?, shift_message), raw_dispatch_text = COALESCE(?, raw_dispatch_text), updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(sh.status ?? existingShift.status, payload.shift_message || null, rawText, nowMs(), sh.id, companyId, buildingSlug).run();
  } else {
    await env.DB.prepare('INSERT INTO shifts (id, company_id, building_slug, date, starts_at, ends_at, status, raw_dispatch_text, floor_order_json, shift_message, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(sh.id, companyId, buildingSlug, sh.date || todayKST(), sh.starts_at ?? Date.now(), sh.ends_at ?? (Date.now() + 6 * 3600000),
        sh.status || 'dispatched', rawText, JSON.stringify(sh.floor_order || []), payload.shift_message || '', nowMs(), nowMs()).run();
  }
  const jobs: Job[] = Array.isArray(payload.jobs) ? payload.jobs : [];
  for (const j of jobs) {
    // Reject any job id already owned by a different tenant (ON CONFLICT guard in upsertJobFull too).
    if (j.id) {
      const owner = await env.DB.prepare('SELECT company_id, building_slug FROM jobs WHERE id = ?').bind(j.id).first();
      if (owner && (owner.company_id !== companyId || owner.building_slug !== buildingSlug)) continue;
    }
    j.company_id = companyId;
    j.building_id = buildingSlug;
    j.shift_id = sh.id;
    await upsertJobFull(env, j);
  }
}

async function applyJobUpsert(env: Env, sess: any, payload: any) {
  const j = payload.job;
  if (!j?.id || j.company_id !== sess.company_id) return;
  if (j.building_id && j.building_id !== sess.building_slug) return;
  const owner = await env.DB.prepare('SELECT company_id, building_slug FROM jobs WHERE id = ?').bind(j.id).first();
  if (owner && (owner.company_id !== sess.company_id || owner.building_slug !== sess.building_slug)) return;
  j.building_id = sess.building_slug;
  await upsertJobFull(env, j);
}

async function applyVehicleSave(env: Env, sess: any, payload: any) {
  const v = payload.vehicle;
  if (!v?.plate_key) return;
  v.plate_key = plateLast4(String(v.plate_key));
  v.plate_display = plateLast4(String(v.plate_display || v.plate_key));
  const existing = await env.DB.prepare('SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? AND plate_key = ?')
    .bind(sess.company_id, sess.building_slug, v.plate_key).first();
  if (existing) {
    await env.DB.prepare('UPDATE vehicles SET plate_display = ?, model = ?, color = ?, notes = ?, scratch_notes_json = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(v.plate_display || existing.plate_display, v.model ?? existing.model, v.color ?? existing.color,
        v.notes ?? existing.notes, JSON.stringify(v.scratch_notes ?? JSON.parse(existing.scratch_notes_json || '[]')), nowMs(), existing.id, sess.company_id, sess.building_slug).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO vehicles (id, company_id, building_slug, plate_key, plate_display, model, color, notes, scratch_notes_json, last_floor_code, last_pillar_code, last_washed_at, seen_count, client_uuid, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(v.id || uid('vh'), sess.company_id, sess.building_slug, v.plate_key, v.plate_display || v.plate_key,
      v.model || '', v.color || '', v.notes || '', JSON.stringify(v.scratch_notes || []),
      v.last_floor_code ?? null, v.last_pillar_code ?? null, v.last_washed_at ?? null, v.seen_count ?? 0,
      v.client_uuid ?? null, v.created_at ?? nowMs(), nowMs()).run();
  }
}

async function applyVehicleNote(env: Env, sess: any, payload: any) {
  const { vehicle_id, kind = 'note', text, created_at = nowMs() } = payload || {};
  if (!vehicle_id || !text) return;
  const v = await env.DB.prepare('SELECT * FROM vehicles WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(vehicle_id, sess.company_id, sess.building_slug).first();
  if (!v) return;
  await env.DB.prepare('INSERT INTO vehicle_notes (id, vehicle_id, company_id, building_slug, kind, text, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(uid('vn'), vehicle_id, sess.company_id, sess.building_slug, kind, String(text).slice(0, 500), created_at).run();
  if (kind === 'scratch') {
    const arr = JSON.parse(v.scratch_notes_json || '[]');
    arr.push(`${new Date(created_at).toISOString().slice(0, 10)} ${text}`);
    await env.DB.prepare('UPDATE vehicles SET scratch_notes_json = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(JSON.stringify(arr), nowMs(), vehicle_id, sess.company_id, sess.building_slug).run();
  } else {
    const notes = v.notes ? `${v.notes} · ${text}` : String(text);
    await env.DB.prepare('UPDATE vehicles SET notes = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(notes.slice(0, 1000), nowMs(), vehicle_id, sess.company_id, sess.building_slug).run();
  }
}

async function applyMessage(env: Env, sess: any, payload: any) {
  if (!payload?.original_text) return;
  // Tenant isolation: a sync message may only reference this session's own shift / job / worker.
  const shiftId = payload.shift_id ?? null;
  if (shiftId) {
    const sh = await env.DB.prepare('SELECT id FROM shifts WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(shiftId, sess.company_id, sess.building_slug).first();
    if (!sh) return;
  }
  const jobId = payload.job_id ?? null;
  if (jobId) {
    const jb = await env.DB.prepare('SELECT id FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(jobId, sess.company_id, sess.building_slug).first();
    if (!jb) return;
  }
  let toSessionId = payload.to_session_id ?? null;
  if (toSessionId) {
    const ts = await env.DB.prepare('SELECT id FROM sessions WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(toSessionId, sess.company_id, sess.building_slug).first();
    if (!ts) toSessionId = null;
  }
  await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uid('ms'), shiftId, sess.company_id, sess.building_slug, jobId,
      sess.role, sess.name, String(payload.original_text).slice(0, 500), payload.original_lang || 'ko', '{}', payload.kind || 'chat', nowMs(), toSessionId, sess.id).run();
}

async function applyPhotoMeta(env: Env, sess: any, payload: any) {
  if (!payload?.id) return;
  if (!payload.job_id) return;
  const job = await env.DB.prepare('SELECT id, shift_id FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(payload.job_id, sess.company_id, sess.building_slug).first();
  if (!job) return;
  await env.DB.prepare('INSERT OR IGNORE INTO job_photos (id, job_id, shift_id, company_id, building_slug, kind, r2_key, content_type, bytes, taken_at, uploaded_at, client_uuid, uploaded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(payload.id, payload.job_id, job.shift_id ?? null, sess.company_id, sess.building_slug, payload.kind || 'before',
      payload.r2_key || null, payload.content_type || null, payload.bytes || 0, payload.taken_at || nowMs(), nowMs(), payload.client_uuid || null, sess.id).run();
}

async function applyCalibration(env: Env, sess: any, payload: any) {
  if (sess.role !== 'manager' && !sess.demo) return;
  const slug = sess.building_slug;
  const floorCode = payload.floor_code;
  const zones: Zone[] = Array.isArray(payload.zones) ? payload.zones : [];
  if (!floorCode) return;
  const b = await env.DB.prepare('SELECT * FROM buildings WHERE slug = ?').bind(slug).first();
  if (!b) return;
  // Custom buildings are private to their creating company — never let another tenant edit them.
  if (!b.is_catalog && b.created_by_company_id && b.created_by_company_id !== sess.company_id) return;
  const floors = JSON.parse(b.floors_json || '[]');
  const next = floors.map((f: any) => (f.code === floorCode ? { ...f, zones } : f));
  await env.DB.prepare('UPDATE buildings SET floors_json = ? WHERE slug = ?').bind(JSON.stringify(next), slug).run();
}

// ── translation: glossary → D1 cache → Workers AI (Uzbek only) ────────────────
async function translateOne(env: Env, text: string, target: Lang): Promise<{ text: string; engine: string; covered: boolean }> {
  const clean = text.trim();
  if (!clean) return { text: '', engine: 'source', covered: true };
  if (!hasHangul(clean)) return { text: clean, engine: 'source', covered: true };
  if (target === 'ko') return { text: clean, engine: 'source', covered: true };
  // layer 1: glossary full
  const g = glossaryTranslate(clean, target);
  if (g.covered) return { text: g.text, engine: 'glossary', covered: true };
  if (clean.includes('·')) {
    const segs = clean.split('·').map((s) => s.trim()).filter(Boolean);
    const tr = segs.map((s) => glossaryTranslate(s, target));
    if (tr.every((x) => x.covered) && tr.some((x) => x.text !== segs[tr.indexOf(x)])) {
      return { text: tr.map((x) => x.text).join(' · '), engine: 'glossary', covered: true };
    }
  }
  // layer 2: D1 cache
  const hash = await sha256Hex(`${clean}|${target}|v2`);
  const cached = await env.DB.prepare('SELECT target_text, engine FROM translations_cache WHERE source_hash = ? AND target_lang = ?').bind(hash, target).first();
  if (cached?.target_text) return { text: cached.target_text, engine: cached.engine || 'cache', covered: true };
  // layer 3: Workers AI
  if (env.AI) {
    try {
      const model = env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
      const sys = `You translate Korean car-wash field notes into natural, accurate Uzbek (Latin script, o'zbek lotin yozuvi). Keep plate numbers, pillar codes (A04, F69), floor codes (B5) and model names exactly as written. Use this exact glossary: 기스주의=Tirnalish xavfi, Wax 세차=Mum (Wax) yuvish, 전체유리=Barcha oynalar, 하단 신경=Pastki qismiga e'tibor, 휠 집중=Disklarga alohida e'tibor, 스티커=Stiker / Ruxsatnoma, 실내=Salon (ichki qism), 트렁크=Bagaj, 매트=Gilamchalar, 전기차 주의=Elektr mashina — ehtiyot. Reply with ONLY the translation.`;
      const out = await env.AI.run(model, { messages: [{ role: 'system', content: sys }, { role: 'user', content: clean }], max_tokens: 200, temperature: 0.1 });
      let translated = typeof out?.response === 'string' ? out.response.trim() : (out?.response?.content ?? '').trim();
      translated = translated.replace(/^["'`]+|["'`]+$/g, '').trim();
      if (translated && translated.length < 800) {
        const tokens = clean.match(/\b[A-F]\d{1,2}\b|\bB[1-5]\b|\b\d{3,4}\b/g) || [];
        const missing = tokens.some((tk) => !translated.includes(tk));
        if (!missing) {
          await env.DB.prepare('INSERT OR REPLACE INTO translations_cache (source_hash, target_lang, source_text, target_text, engine, created_at) VALUES (?,?,?,?,?,?)')
            .bind(hash, target, clean, translated, 'ai', nowMs()).run();
          return { text: translated, engine: 'ai', covered: true };
        }
      }
    } catch { /* fall through */ }
  }
  const partial = glossaryTranslate(clean, target);
  return { text: partial.covered ? partial.text : clean, engine: 'fallback', covered: false };
}

async function handleTranslate(env: Env, request: Request): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const texts: string[] = Array.isArray(body.texts) ? body.texts.slice(0, 40).map((t: any) => String(t ?? '')) : [];
  const target: Lang = body.target === 'ko' ? 'ko' : 'uz';
  const translations = [];
  for (const text of texts) translations.push({ source: text, ...(await translateOne(env, text, target)) });
  return json({ translations, target });
}

// ── incremental shift merge ───────────────────────────────────────────────────
async function handleShiftMerge(env: Env, shiftId: string, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const text = String(body.text || '').trim();
  if (!text) return err('text required', 400, 'empty_text');
  const shift = await env.DB.prepare('SELECT * FROM shifts WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(shiftId, sess.company_id, sess.building_slug).first();
  if (!shift) return err('shift not found', 404);
  const building = await getBuilding(env, shift.building_slug);
  if (!building) return err('building missing', 500);
  const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
    .bind(shiftId, sess.company_id, sess.building_slug).all();
  const existing: Job[] = (jr.results || []).map(rowToJob);

  const parsed = parseDispatch(text, {
    floorAlias: building.floor_alias, floorOrder: building.floor_order,
    zones: building.floors[0]?.zones.map((z) => z.code),
  });

  let workerSessionId: string | null = body.worker_session_id ? String(body.worker_session_id) : null;
  let workerName: string | null = null;
  if (workerSessionId) {
    const ws = await env.DB.prepare('SELECT name FROM sessions WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(workerSessionId, sess.company_id, sess.building_slug).first();
    // Unknown / foreign worker session → drop the target so the car stays in the shared (unassigned) pool.
    if (!ws) { workerSessionId = null; } else { workerName = ws.name ?? null; }
  }

  const keyOf = (j: { floor_code: string; pillar_code: string; plate_key: string | null }) => `${j.floor_code}|${j.pillar_code}|${j.plate_key || ''}`;
  const existingKeys = new Set(existing.map(keyOf));
  const fresh = parsed.jobs.filter((p) => !existingKeys.has(`${p.floor}|${p.pillar}|${p.plate_key || ''}`));

  const now = nowMs();
  const maxOrder = existing.reduce((m, j) => Math.max(m, j.route_order || 0), 0);
  const added: Job[] = fresh.map((p, idx) => ({
    id: uid('jb'), shift_id: shiftId, company_id: sess.company_id, building_id: building.slug,
    floor_code: p.floor, pillar_code: p.pillar,
    plate: p.plate != null ? plateLast4(p.plate) : null,
    plate_key: p.plate_key != null ? plateLast4(p.plate_key) : null,
    model_text: p.model_text, tags: p.tags, note_original: p.note_original,
    route_order: maxOrder + idx + 1, status: 'queued', source: 'dispatch_parse',
    raw_line: p.raw_line ? redactPlates(p.raw_line) : p.raw_line,
    needs_review: p.needs_review, confidence: p.confidence,
    assigned_worker_id: workerSessionId, assigned_name: workerName,
    client_uuid: uid('cu'), created_at: now, updated_at: now,
  }));
  for (const j of added) await upsertJobFull(env, j);

  // Re-optimize ONLY the remaining (queued / in-progress) jobs. Completed cars are untouched.
  const merged = mergeRemainingRoute(
    existing.map((j) => ({ id: j.id, floor_code: j.floor_code, pillar_code: j.pillar_code, route_order: j.route_order, status: j.status, done_at: j.done_at })),
    added.map((j) => ({ id: j.id, floor_code: j.floor_code, pillar_code: j.pillar_code, route_order: j.route_order, status: j.status, done_at: j.done_at })),
    building.floor_order ?? building.floors.map((f) => f.code).reverse(),
    zonesByFloor(building),
  );
  const tailIds = new Set(merged.tail_ids);
  for (const r of merged.remaining) {
    await env.DB.prepare('UPDATE jobs SET route_order = ?, route_section = ?, walk_seconds_est = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(r.route_order, r.route_section || null, r.walk_seconds_est ?? 0, now, r.id, sess.company_id, sess.building_slug).run();
  }

  const jobForMsg = added[0]?.id ?? null;
  if (added.length > 0) {
    const koSummary = added.map((j) => `${j.floor_code} ${j.pillar_code} ${j.plate || ''}${tailIds.has(j.id) ? ` (${RETURN_TAIL_SECTION})` : ''}`.trim()).join(' · ');
    const uzSummary = `${added.length} ta yangi mashina qo'shildi: ${added.map((j) => `${j.floor_code} ${j.pillar_code} ${j.plate || ''}${tailIds.has(j.id) ? ' — Qaytish' : ''}`.trim()).join(' · ')}`;
    const targets = workerSessionId ? [workerSessionId] : [];
    if (!workerSessionId) {
      const ws = await env.DB.prepare("SELECT id FROM sessions WHERE company_id = ? AND building_slug = ? AND role = 'worker' ORDER BY created_at DESC LIMIT 5").bind(sess.company_id, shift.building_slug).all();
      for (const w of ws.results || []) targets.push(w.id);
    }
    const msgId = uid('ms');
    await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, read_by_worker, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(msgId, shiftId, sess.company_id, shift.building_slug, jobForMsg, 'manager', sess.name || '팀장님',
        koSummary.slice(0, 500), 'ko', JSON.stringify({ ko: koSummary, uz: uzSummary }), 'new_car', now, workerSessionId, 0, sess.id).run();
    // PIPA: Telegram push payloads never carry plate numbers — floor · pillar (+ tail flag) only.
    const pushLines = added.map((j) => `${j.floor_code} · ${j.pillar_code}${tailIds.has(j.id) ? ' — Qaytish / 복귀' : ''}`);
    const tgText = stripPlatesForPush(`🚗 <b>Yangi mashina!</b>\n${pushLines.join('\n')}\n—————\n${added.length} ta yangi mashina qo'shildi`);
    await pushTelegramToSessions(env, targets, tgText, jobForMsg);
  }

  await env.DB.prepare('UPDATE shifts SET raw_dispatch_text = COALESCE(raw_dispatch_text, \'\') || ? , updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(`\n---\n${redactPlates(text)}`, now, shiftId, sess.company_id, sess.building_slug).run();

  const updated = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
    .bind(shiftId, sess.company_id, sess.building_slug).all();
  return json({
    ok: true, added_count: added.length, added: added.map(rowToJob),
    unresolved: parsed.unresolved, jobs: (updated.results || []).map(rowToJob),
    kept_done: existing.filter((j) => j.status === 'done').length,
    tail_ids: merged.tail_ids, tail_count: merged.tail_ids.length, server_time: now,
  });
}

// ── in-app messaging ──────────────────────────────────────────────────────────
async function handleMessagesGet(env: Env, url: URL, sess: any): Promise<Response> {
  const askedShift = url.searchParams.get('shift_id');
  let shiftId = askedShift;
  if (askedShift) {
    const sh = await env.DB.prepare('SELECT id FROM shifts WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(askedShift, sess.company_id, sess.building_slug).first();
    if (!sh) return err('shift not found', 404);
  } else {
    shiftId = (await latestShiftFor(env, sess.company_id, sess.building_slug))?.id || null;
  }
  const messages = await recentMessages(env, sess.company_id, shiftId, sess.id, 100, sess.building_slug, seesAllJobs(sess));
  return json({ messages, shift_id: shiftId, server_time: nowMs() });
}

async function handleMessagePost(env: Env, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const text = String(body.text || '').trim().slice(0, 500);
  if (!text) return err('text required', 400);
  let shiftId: string | null;
  if (body.shift_id) {
    const sh = await env.DB.prepare('SELECT id FROM shifts WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(String(body.shift_id), sess.company_id, sess.building_slug).first();
    if (!sh) return err('shift not found', 404);
    shiftId = sh.id;
  } else {
    shiftId = (await latestShiftFor(env, sess.company_id, sess.building_slug))?.id || null;
  }
  const jobId = body.job_id ? String(body.job_id) : null;
  if (jobId) {
    const jb = await env.DB.prepare('SELECT id FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(jobId, sess.company_id, sess.building_slug).first();
    if (!jb) return err('job not found', 404);
  }
  const kind = String(body.kind || 'chat').slice(0, 20);
  let toSessionId: string | null = body.to_session_id ? String(body.to_session_id) : null;
  if (toSessionId) {
    const ts = await env.DB.prepare('SELECT id FROM sessions WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(toSessionId, sess.company_id, sess.building_slug).first();
    if (!ts) return err('recipient not found', 404);
  }
  const originalLang = hasHangul(text) ? 'ko' : 'uz';
  const uz = originalLang === 'ko' ? (await translateOne(env, text, 'uz')).text : text;
  const translations: Record<string, string> = originalLang === 'ko' ? { ko: text, uz } : { ko: '', uz: text };
  const id = uid('ms');
  const now = nowMs();
  await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, read_by_worker, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, shiftId, sess.company_id, sess.building_slug, jobId, sess.role, sess.name || (sess.role === 'manager' ? '팀장님' : 'Ishchi'),
      text, originalLang, JSON.stringify(translations), kind, now, toSessionId, 0, sess.id).run();

  let pushed = 0;
  if (sess.role === 'manager' || sess.demo) {
    const targets: string[] = [];
    if (toSessionId) targets.push(toSessionId);
    else {
      const ws = await env.DB.prepare("SELECT id FROM sessions WHERE company_id = ? AND building_slug = ? AND role = 'worker' ORDER BY created_at DESC LIMIT 5").bind(sess.company_id, sess.building_slug).all();
      for (const w of ws.results || []) targets.push(w.id);
    }
    const head = kind === 'new_car' ? '🚗 <b>Yangi mashina</b>' : '💬 <b>팀장님 xabari</b>';
    // PIPA: strip any plate numbers (full or 4-digit suffix) before Telegram push.
    const tgKo = stripPlatesForPush(originalLang === 'ko' ? text : (translations.ko || uz));
    const tgUz = stripPlatesForPush(uz);
    const tg = `${head}\n${escHtml(tgKo)}\n—————\n${escHtml(tgUz)}`;
    pushed = await pushTelegramToSessions(env, targets, tg, jobId);
  }
  return json({
    ok: true, pushed_to_telegram: pushed,
    message: { id, shift_id: shiftId, job_id: jobId, from_role: sess.role, from_name: sess.name, to_session_id: toSessionId, original_text: text, original_lang: originalLang, translations, kind, created_at: now, read_by_worker: false },
  });
}

// ── live / team ───────────────────────────────────────────────────────────────
async function handleLive(env: Env, url: URL, sess: any): Promise<Response> {
  const shiftId = url.searchParams.get('shift_id');
  let shiftRow: any;
  if (shiftId) shiftRow = await env.DB.prepare('SELECT * FROM shifts WHERE id = ? AND company_id = ? AND building_slug = ?').bind(shiftId, sess.company_id, sess.building_slug).first();
  else shiftRow = await latestShiftFor(env, sess.company_id, sess.building_slug);
  if (!shiftRow) return json({ shift: null, jobs: [], workers: [], alerts: [], messages: [], fetched_at: nowMs() });
  const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
    .bind(shiftRow.id, sess.company_id, sess.building_slug).all();
  const jobs: Job[] = visibleJobsFor((jr.results || []).map(rowToJob), sess);
  const sr = await env.DB.prepare('SELECT id, name, role, lang, last_seen_at, demo, telegram_chat_id FROM sessions WHERE company_id = ? AND building_slug = ? ORDER BY created_at ASC')
    .bind(sess.company_id, sess.building_slug).all();
  const sessionRows = seesAllJobs(sess) ? (sr.results || []) : (sr.results || []).filter((s: any) => s.id === sess.id);
  const now = nowMs();
  const workers = sessionRows.map((s: any) => {
    const mine = jobs.filter((j) => j.assigned_worker_id === s.id || (!j.assigned_worker_id && s.role === 'worker'));
    const done = mine.filter((j) => j.status === 'done');
    const doneDurs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
    const avg = doneDurs.length ? Math.round(doneDurs.reduce((a, b) => a + b, 0) / doneDurs.length) : null;
    const current = mine.find((j) => j.status === 'in_progress') || null;
    return {
      session_id: s.id, name: s.name || 'Crew', role: s.role, lang: s.lang,
      done: done.length, skipped: mine.filter((j) => j.status === 'skipped').length,
      issues: mine.filter((j) => j.status === 'issue').length,
      cant_find: mine.filter((j) => j.status === 'cant_find').length,
      in_progress: mine.filter((j) => j.status === 'in_progress').length,
      avg_sec: avg, last_seen_at: s.last_seen_at, online: s.last_seen_at ? now - s.last_seen_at < 5 * 60 * 1000 : false,
      current_job: current, telegram_linked: !!s.telegram_chat_id,
    };
  });
  const alerts = jobs.filter((j) => j.status === 'cant_find' || j.status === 'issue');
  const messages = await recentMessages(env, sess.company_id, shiftRow.id, sess.id, 60, sess.building_slug, seesAllJobs(sess));
  return json({ shift: rowToShift(shiftRow), jobs, workers, alerts, messages, fetched_at: now });
}

async function handleTeam(env: Env, sess: any): Promise<Response> {
  const sr = await env.DB.prepare('SELECT id, name, role, lang, last_seen_at, created_at, demo FROM sessions WHERE company_id = ? AND building_slug = ? ORDER BY created_at ASC')
    .bind(sess.company_id, sess.building_slug).all();
  const shiftRow = await latestShiftFor(env, sess.company_id, sess.building_slug);
  let jobs: Job[] = [];
  if (shiftRow) {
    const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
      .bind(shiftRow.id, sess.company_id, sess.building_slug).all();
    jobs = visibleJobsFor((jr.results || []).map(rowToJob), sess);
  }
  const members = [];
  for (const s of sr.results || []) {
    const mine = jobs.filter((j) => j.assigned_worker_id === s.id);
    const done = mine.filter((j) => j.status === 'done');
    const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
    members.push({
      id: s.id, name: s.name || 'Crew', role: s.role, lang: s.lang, last_seen_at: s.last_seen_at,
      done: done.length, total: mine.length,
      skipped: mine.filter((j) => j.status === 'skipped').length,
      issues: mine.filter((j) => j.status === 'issue').length,
      avg_sec: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
      wash_seconds: durs.reduce((a, b) => a + b, 0),
    });
  }
  return json({ members, shift: shiftRow ? rowToShift(shiftRow) : null, jobs });
}

// ── photos (R2) ───────────────────────────────────────────────────────────────
async function handlePhotoUpload(env: Env, request: Request, sess: any): Promise<Response> {
  const form = await request.formData();
  const file = form.get('file') as any;
  if (!file || typeof file === 'string') return err('file required', 400);
  const size = file.size ?? 0;
  if (size > 6 * 1024 * 1024) return err('file too large', 413);
  const jobId = String(form.get('job_id') || '');
  const kind = String(form.get('kind') || 'before');
  const takenAt = Number(form.get('taken_at') || nowMs());
  const clientUuid = String(form.get('client_uuid') || uid('ph'));
  const existing = await env.DB.prepare('SELECT * FROM job_photos WHERE client_uuid = ? AND company_id = ? AND building_slug = ?')
    .bind(clientUuid, sess.company_id, sess.building_slug).first();
  if (existing) {
    return json({ photo: { id: existing.id, job_id: existing.job_id, kind: existing.kind, taken_at: existing.taken_at, uploaded_at: existing.uploaded_at, client_uuid: existing.client_uuid } });
  }
  const job = await env.DB.prepare('SELECT id, shift_id FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(jobId, sess.company_id, sess.building_slug).first();
  if (!job) return err('job not found', 404);
  const shiftId = job.shift_id || null;
  const ct = file.type || 'image/jpeg';
  const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
  const id = uid('ph');
  const r2Key = `np/${sess.company_id}/${sess.building_slug}/${job.shift_id}/${jobId}/${id}.${ext}`;
  const bytes = await file.arrayBuffer();
  await env.PHOTOS.put(r2Key, bytes, { httpMetadata: { contentType: ct } });
  await env.DB.prepare('INSERT INTO job_photos (id, job_id, shift_id, company_id, building_slug, kind, r2_key, content_type, bytes, taken_at, uploaded_at, client_uuid, uploaded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, jobId, shiftId, sess.company_id, sess.building_slug, kind, r2Key, ct, size, takenAt, nowMs(), clientUuid, sess.id).run();
  await env.DB.prepare('UPDATE jobs SET photo_count = COALESCE(photo_count, 0) + 1 WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(jobId, sess.company_id, sess.building_slug).run();
  return json({ photo: { id, job_id: jobId, shift_id: shiftId, kind, taken_at: takenAt, uploaded_at: nowMs(), client_uuid: clientUuid } });
}

async function handlePhotoFile(env: Env, photoId: string, url: URL): Promise<Response> {
  const token = url.searchParams.get('token');
  if (!token) return err('unauthorized', 401);
  const sess = await env.DB.prepare('SELECT * FROM sessions WHERE token = ?').bind(token).first();
  if (!sess) return err('unauthorized', 401);
  const photo = await env.DB.prepare('SELECT * FROM job_photos WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(photoId, sess.company_id, sess.building_slug).first();
  if (!photo?.r2_key) return err('not found', 404);
  const obj = await env.PHOTOS.get(photo.r2_key);
  if (!obj) return err('not found', 404);
  const body = await obj.arrayBuffer();
  return new Response(body, { headers: { 'content-type': photo.content_type || 'image/jpeg', 'cache-control': 'private, max-age=3600', ...cors() } });
}

// ── buildings / invites / replies ─────────────────────────────────────────────
async function handleBuildingCreate(env: Env, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) return err('name required', 400);
  const levels = Math.min(7, Math.max(1, Number(body.levels) || 3));
  const b = await ensureBuilding(env, { name, levels }, sess.company_id);
  if (!b) return err('building not available', 404);
  await linkCompanyBuilding(env, sess.company_id, b.slug);
  return json({ building: b, state: await buildState(env, sess) });
}

async function handleSessionBuilding(env: Env, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const slug = String(body.building_id || '');
  const link = await env.DB.prepare('SELECT * FROM company_buildings WHERE company_id = ? AND building_slug = ?').bind(sess.company_id, slug).first();
  if (!link) return err('not in portfolio', 404);
  await env.DB.prepare('UPDATE sessions SET building_slug = ? WHERE id = ?').bind(slug, sess.id).run();
  const next = await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(sess.id).first();
  return json(await buildState(env, next));
}

async function handleInviteRotate(env: Env, sess: any): Promise<Response> {
  await env.DB.prepare('UPDATE invite_codes SET revoked_at = ? WHERE company_id = ? AND building_slug = ? AND revoked_at IS NULL')
    .bind(nowMs(), sess.company_id, sess.building_slug).run();
  const code = await generateInviteCode(env, sess.company_id, sess.building_slug, 'worker', sess.building_slug);
  return json({ code });
}

async function handleShiftClose(env: Env, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
  await env.DB.prepare('UPDATE shifts SET status = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind('closed', nowMs(), String(body.shift_id || ''), sess.company_id, sess.building_slug).run();
  return json({ ok: true });
}

async function handleJobReply(env: Env, jobId: string, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const reply = String(body.reply || '').trim().slice(0, 300);
  if (!reply) return err('reply required', 400);
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(jobId, sess.company_id, sess.building_slug).first();
  if (!job) return err('job not found', 404);
  await env.DB.prepare('UPDATE jobs SET manager_reply = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(reply, nowMs(), jobId, sess.company_id, sess.building_slug).run();
  const uz = hasHangul(reply) ? (await translateOne(env, reply, 'uz')).text : reply;
  await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uid('ms'), job.shift_id, sess.company_id, job.building_slug, jobId, sess.role, sess.name, reply, hasHangul(reply) ? 'ko' : 'uz', JSON.stringify({ ko: hasHangul(reply) ? reply : '', uz }), 'reply', nowMs(), job.assigned_worker_id ?? null, sess.id).run();
  return json({ ok: true });
}

async function handleTelegramLink(env: Env, sess: any): Promise<Response> {
  if (!env.TELEGRAM_BOT_TOKEN) return err('Telegram bot is not configured on this server.', 503, 'telegram_not_configured');
  let token = sess.telegram_link_token;
  if (!token) {
    token = randomToken(12).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    await env.DB.prepare('UPDATE sessions SET telegram_link_token = ? WHERE id = ?').bind(token, sess.id).run();
  }
  return json({ ok: true, deepLink: `https://t.me/${telegramBotUsername(env)}?start=link_${token}`, botUsername: telegramBotUsername(env), linked: !!sess.telegram_chat_id });
}

// ── main fetch ────────────────────────────────────────────────────────────────
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });

    if (!path.startsWith('/api/')) {
      try { return await env.ASSETS.fetch(request); } catch { return new Response('Not found', { status: 404 }); }
    }

    try {
      if (path === '/api/health') return json({ ok: true, version: VERSION, name: 'NightOps', ts: nowMs() });
      if (path === '/api/catalog') return json({ companies: COMPANY_PRESETS, buildings: BUILDING_CATALOG });

      /* public auth + telegram webhook */
      const authResp = await handleAuth(env, request, path, url);
      if (authResp) return authResp;
      if (path === '/api/telegram/webhook' && request.method === 'POST') return await handleTelegramWebhook(env, request);

      if (path === '/api/onboard' && request.method === 'POST') return await handleOnboard(env, request);
      if (path === '/api/join' && request.method === 'POST') return await handleJoin(env, request);

      const sess = await authSession(env, request, url);

      if (path.startsWith('/api/photos/') && path.endsWith('/file')) {
        const id = path.split('/')[3];
        return await handlePhotoFile(env, id, url);
      }

      if (!sess) return err('unauthorized', 401, 'no_session');
      await touchSession(env, sess);

      if (path === '/api/state' && request.method === 'GET') return json(await buildState(env, sess, request, url));
      if (path === '/api/sync' && request.method === 'POST') return await handleSync(env, request, sess);
      if (path === '/api/translate' && request.method === 'POST') return await handleTranslate(env, request);
      if (path === '/api/live' && request.method === 'GET') return await handleLive(env, url, sess);
      if (path === '/api/team' && request.method === 'GET') return await handleTeam(env, sess);
      if (path === '/api/photos' && request.method === 'POST') return await handlePhotoUpload(env, request, sess);
      if (path === '/api/buildings' && request.method === 'POST') return await handleBuildingCreate(env, request, sess);
      if (path === '/api/session/building' && request.method === 'POST') return await handleSessionBuilding(env, request, sess);
      if (path === '/api/invites/rotate' && request.method === 'POST') return await handleInviteRotate(env, sess);
      if (path === '/api/shift/close' && request.method === 'POST') return await handleShiftClose(env, request, sess);
      if (path === '/api/messages' && request.method === 'GET') return await handleMessagesGet(env, url, sess);
      if (path === '/api/messages' && request.method === 'POST') return await handleMessagePost(env, request, sess);
      if (path === '/api/telegram/link' && request.method === 'POST') return await handleTelegramLink(env, sess);

      const mergeMatch = path.match(/^\/api\/shifts\/([^/]+)\/merge$/);
      if (mergeMatch && request.method === 'POST') return await handleShiftMerge(env, mergeMatch[1], request, sess);

      const replyMatch = path.match(/^\/api\/jobs\/([^/]+)\/reply$/);
      if (replyMatch && request.method === 'POST') return await handleJobReply(env, replyMatch[1], request, sess);

      return err('not found', 404);
    } catch (e: any) {
      return err(e?.message || 'internal error', 500);
    }
  },
};
