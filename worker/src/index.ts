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
import { runAiChat, filterGroundedAddCars, type AiContext, type AiAction } from './ai';
import { extractPdfText, extractXlsxRows, parseCarsFromRows, parseCarsFromText, parseCsvText, visionTranscribe, geminiExtractCars, upstageExtractCars, type ExtractedCar } from './extract';
import { reportXlsx, reportHwpx, reportHtml, reportPdf, type ReportBundle, type ReportWorkerRow, type ReportFloorRow, type ReportAttendanceRow, type ReportAttendanceSummary, type ReportPayrollRow, type ReportDayRow, type ReportWeekRow, type ReportSummary, type ReportJobRow, type ReportLang } from './reports';
import { nightOffFor, upcomingHolidays, holidayName } from '../../src/shared/holidays';
import { buildCalendarIcs, holidayEvents, shiftEvent } from './calendar';
import { ttsAudio, TTS_MAX_CHARS } from './tts';
import { tgCommands, tgHelpText, tgIntent, tgLang, tgReplyKeyboard, tgRouteText, tgStatsText, tgVehicleListText, NIGHTSOPS_APP_URL, type TgLang } from './telegram-bot';
import { mailConfigured, sendMail, verificationCodeEmail } from './mail';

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
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  UPSTAGE_API_KEY?: string;
  UPSTAGE_MODEL?: string;
  BREVO_API_KEY?: string;
  MAIL_FROM?: string;
  /** Optional Telegram webhook secret (`setWebhook` secret_token). When set, the webhook header must match. */
  TELEGRAM_WEBHOOK_SECRET?: string;
}

type D1Database = any;
type R2Bucket = any;
type Fetcher = any;

const VERSION = '3.0.14';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_DAYS = 30;
const OAUTH_STATE_COOKIE = 'np_oauth_state';
const TELEGRAM_LOGIN_TTL_MS = 10 * 60_000;
const TELEGRAM_LOGIN_GRACE_MS = 30_000;
// v3.0.13: one-time Telegram → app login handoff (in-app browser has no Safari cookie).
const TG_OPEN_TTL_MS = 5 * 60_000;
// v3.0.13: 6-digit Email sign-in / linking codes.
const EMAIL_CODE_TTL_MS = 10 * 60_000;
const EMAIL_RESEND_GAP_MS = 30_000;
const EMAIL_HOURLY_PER_EMAIL = 6;
const EMAIL_HOURLY_PER_IP = 20;
const EMAIL_MAX_ATTEMPTS = 5;
// Dedicated NightOps Kakao Developers app (ID 1702511) — never reuse Iqra's app (1700603).
const DEFAULT_KAKAO_CLIENT_ID = '0175197d8d2df1e0ead61d009a0e12f1';
const CANONICAL_ORIGIN = 'https://nightops.useclasspilot.com';

function cors(): Record<string, string> {
  return {
    // The app is served same-origin by this Worker; an explicit origin replaces the old `*` so an
    // unrelated website can never read API responses in a visitor's browser.
    'access-control-allow-origin': CANONICAL_ORIGIN,
    'access-control-allow-headers': 'content-type, x-np-token, x-np-auth, authorization',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    vary: 'Origin',
  };
}

/* ── security hardening (#10513) ─────────────────────────────────────────── */
const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=(self)',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-permitted-cross-domain-policies': 'none',
  // Same-origin only: the PWA's fonts, scripts, photos and TTS audio all come from this Worker;
  // blob:/data: cover in-browser photo previews and generated report downloads.
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
};

/** Attach the security response headers to every Worker response (API, assets, redirects, errors). */
function withSecurityHeaders(res: Response): Response {
  try {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } catch {
    return res;
  }
}

/* Best-effort per-isolate sliding-window rate limiter (auth, AI chat, uploads, TTS). */
const RATE_BUCKETS = new Map<string, { start: number; count: number }>();
function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  if (RATE_BUCKETS.size > 5000) {
    for (const [k, b] of RATE_BUCKETS) if (now - b.start > 10 * 60_000) RATE_BUCKETS.delete(k);
    if (RATE_BUCKETS.size > 5000) RATE_BUCKETS.clear();
  }
  const b = RATE_BUCKETS.get(key);
  if (!b || now - b.start >= windowMs) { RATE_BUCKETS.set(key, { start: now, count: 1 }); return true; }
  if (b.count >= limit) return false;
  b.count++;
  return true;
}
function clientIp(request: Request): string {
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
}
function rateLimitedResp(retryAfter = 60): Response {
  return json({ error: 'Too many requests. Please try again shortly.', code: 'rate_limited' }, 429, { 'retry-after': String(retryAfter) });
}

/** Authoritative limiter: local isolate fast-path + D1 sliding-window counter shared across isolates. Fails open. */
async function rateLimitD1(env: Env, key: string, limit: number, windowMs: number): Promise<boolean> {
  if (!rateLimit(key, limit, windowMs)) return false;
  try {
    const now = Date.now();
    // Atomic conditional upsert: parallel requests can never push a window past its cap.
    const done = await env.DB.prepare(
      `INSERT INTO rate_limits (bucket_key, window_start, count) VALUES (?1,?2,1)
       ON CONFLICT(bucket_key) DO UPDATE SET
         count = CASE WHEN rate_limits.window_start <= ?3 THEN 1 ELSE rate_limits.count + 1 END,
         window_start = CASE WHEN rate_limits.window_start <= ?4 THEN ?5 ELSE rate_limits.window_start END
       WHERE rate_limits.window_start <= ?6 OR rate_limits.count < ?7`,
    )
      .bind(key, now, now - windowMs, now - windowMs, now, now - windowMs, limit)
      .run();
    const allowed = Number(done?.meta?.changes ?? 0) === 1;
    if (allowed && Math.random() < 0.03) {
      // 25 h keeps every possible window (longest is 24 h) safe from premature deletion.
      await env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(now - 25 * 3600_000).run().catch(() => undefined);
    }
    return allowed;
  } catch {
    return true; // fail open — a DB hiccup must never block sign-in or AI
  }
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(), ...SECURITY_HEADERS, ...extra },
  });
}

function err(message: string, status = 400, code?: string): Response {
  return json({ error: message, code }, status);
}

function redirect(location: string, extra: Record<string, string> = {}): Response {
  return new Response(null, { status: 302, headers: { Location: location, ...cors(), ...SECURITY_HEADERS, ...extra } });
}

function uid(prefix = ''): string {
  const b = new Uint8Array(10);
  crypto.getRandomValues(b);
  const hex = Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
  return prefix ? `${prefix}_${hex}` : hex;
}

function nowMs() { return Date.now(); }

/** Split an array into bounded chunks (D1 caps bound parameters per statement, so IN (...) lists stay ≤ 80). */
function chunkArr<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
const inPlaceholders = (n: number) => Array.from({ length: n }, () => '?').join(',');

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
      referral_bonus_slots: Number(companyRow.referral_bonus_slots || 0),
      max_workers: 5 + Number(companyRow.referral_bonus_slots || 0),
    } : null,
    building, buildings, shift, jobs, vehicles, photos, messages,
    server_time: nowMs(),
  };
}

// ── auth: accounts (Google / Kakao / Telegram) ────────────────────────────────
/** Allowlisted origins for OAuth `from`/state redirects — canonical domain + local dev only (no open redirect). */
const ALLOWED_AUTH_ORIGINS = new Set(['https://nightops.useclasspilot.com']);
function isAllowedAuthOrigin(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (ALLOWED_AUTH_ORIGINS.has(u.origin)) return true;
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch { return false; }
}
function appBase(env: Env, request: Request): string {
  const raw = (env.APP_BASE_URL || new URL(request.url).origin || CANONICAL_ORIGIN).replace(/\/$/, '');
  if (!isAllowedAuthOrigin(raw)) return CANONICAL_ORIGIN;
  return new URL(raw).origin;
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

/* ── 1-person = 1-account session hint cookie ───────────────────────────────
 * A signed HttpOnly `np_uid` cookie remembers which NightOps account is active in this browser.
 * If the person signs in with another provider (Google / KakaoTalk / Telegram) while this cookie is
 * valid, the provider is linked to the SAME user_id instead of creating a second account.
 * Signed with SESSION_SECRET — fails closed when the secret is missing or the signature is wrong. */
const UID_COOKIE = 'np_uid';
async function signUidPayload(env: Env, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET || ''), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
  return Array.from(sig).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
async function uidCookieHeader(env: Env, request: Request, userId: string): Promise<string> {
  const expires = nowMs() + SESSION_DAYS * 86_400_000;
  const sig = env.SESSION_SECRET ? await signUidPayload(env, `${userId}.${expires}`) : '';
  const secure = new URL(request.url).protocol === 'https:' ? ' Secure' : '';
  return `${UID_COOKIE}=${userId}.${expires}.${sig}; Path=/; Max-Age=${SESSION_DAYS * 86_400}; HttpOnly; SameSite=Lax;${secure}`;
}
function clearUidCookieHeader(): string {
  return `${UID_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`;
}
function uidCookieRaw(request: Request): string {
  const cookie = (request.headers.get('Cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${UID_COOKIE}=`));
  return cookie ? cookie.slice(UID_COOKIE.length + 1) : '';
}
export async function authUserFromCookie(env: Env, request: Request): Promise<any | null> {
  if (!env.SESSION_SECRET) return null;
  const raw = uidCookieRaw(request);
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  const [userId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!userId || !Number.isFinite(exp) || exp <= nowMs()) return null;
  const expect = await signUidPayload(env, `${userId}.${expStr}`);
  if (!sig || !safeEqual(sig, expect)) return null;
  return env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(userId).first();
}
function withCookies(res: Response, cookies: Array<string | null | undefined>): Response {
  for (const c of cookies) if (c) res.headers.append('Set-Cookie', c);
  return res;
}
async function mintLinkNonce(env: Env, userId: string, provider: Provider): Promise<string> {
  const linkNonce = randomToken(18).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  await env.DB.prepare('DELETE FROM identity_link_codes WHERE created_at < ?1').bind(nowMs() - 15 * 60_000).run().catch(() => undefined);
  await env.DB.prepare('INSERT INTO identity_link_codes (nonce, user_id, provider, created_at) VALUES (?1,?2,?3,?4)').bind(linkNonce, userId, provider, nowMs()).run();
  return linkNonce;
}

/* ── v3: unified single-account identity linking ─────────────────────────────
 * One `users` row can own Google + KakaoTalk + Telegram identities in `user_identities`.
 * A returning OAuth login auto-links by provider id, legacy users column, or a VERIFIED email.
 * A signed-in user can link another provider into the SAME account via /api/auth/link/start. */
type Provider = 'google' | 'kakao' | 'telegram' | 'email';
const PROVIDER_COL: Record<Provider, string> = { google: 'google_id', kakao: 'kakao_id', telegram: 'telegram_id', email: 'email' };
const FAKE_EMAIL_SUFFIX = '@login.nightops.app';
const isFakeEmail = (e: unknown) => !e || String(e).includes(FAKE_EMAIL_SUFFIX);

async function identitiesForUser(env: Env, userId: string): Promise<any[]> {
  const r = await env.DB.prepare('SELECT provider, provider_user_id, email, display_name, created_at FROM user_identities WHERE user_id = ?1 ORDER BY created_at ASC').bind(userId).all();
  // Synthetic placeholder addresses (kakao_123@login.nightops.app) are internal keys; never expose them to the client.
  return (r.results || []).map((x: any) => ({ provider: x.provider, provider_user_id: x.provider_user_id, email: isFakeEmail(x.email) ? null : x.email, display_name: x.display_name || null, created_at: x.created_at }));
}

async function ensureIdentity(env: Env, userId: string, provider: Provider, providerUserId: string, email: string | null | undefined, displayName: string | null | undefined, createdAt = nowMs()): Promise<void> {
  const existing = await env.DB.prepare('SELECT id, user_id FROM user_identities WHERE provider = ?1 AND provider_user_id = ?2').bind(provider, providerUserId).first();
  if (existing) {
    await env.DB.prepare('UPDATE user_identities SET email = COALESCE(?1, email), display_name = COALESCE(?2, display_name) WHERE id = ?3')
      .bind(email || null, displayName || null, existing.id).run();
    return;
  }
  await env.DB.prepare('INSERT OR IGNORE INTO user_identities (id, user_id, provider, provider_user_id, email, display_name, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)')
    .bind(uid('uid'), userId, provider, providerUserId, email || null, displayName || null, createdAt).run();
}

export async function findUserByIdentity(env: Env, provider: Provider, externalId: string): Promise<any | null> {
  const ident = await env.DB.prepare('SELECT user_id FROM user_identities WHERE provider = ?1 AND provider_user_id = ?2').bind(provider, externalId).first();
  if (ident?.user_id) return env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(ident.user_id).first();
  const legacy = await env.DB.prepare(`SELECT * FROM users WHERE ${PROVIDER_COL[provider]} = ?1`).bind(externalId).first();
  if (legacy) {
    await ensureIdentity(env, legacy.id, provider, externalId, legacy.email, legacy.name, legacy.created_at || nowMs());
    return legacy;
  }
  return null;
}

/**
 * One person, one account — fold a provider-only "ghost" account into the account the person is
 * signed into right now. A ghost is an account that was auto-created by a quick sign-in (e.g. a
 * Telegram login that landed on a fresh account) and owns nothing: no operational shift sessions,
 * no other provider identities. When that same provider login is explicitly linked from the real
 * account, we move the identity + login sessions over and delete the ghost row.
 * Returns false (conflict) when the provider identity belongs to a real, separate account.
 */
async function foldProviderOnlyAccount(
  env: Env, ghostUserId: string, targetUserId: string, provider: Provider, externalId: string, cleanName: string, cleanEmail: string,
): Promise<boolean> {
  if (!ghostUserId || !targetUserId || ghostUserId === targetUserId) return targetUserId === ghostUserId;
  try {
    // Real account guard 1: any operational (shift) session → never merge.
    const ops = await env.DB.prepare('SELECT id FROM sessions WHERE user_id = ?1 LIMIT 1').bind(ghostUserId).first();
    if (ops) return false;
    // Real account guard 2: the ghost must own ONLY this one identity (nothing else attached).
    const idents = await env.DB.prepare('SELECT provider, provider_user_id FROM user_identities WHERE user_id = ?1').bind(ghostUserId).all();
    const rows = idents.results || [];
    if (rows.some((r: any) => !(r.provider === provider && String(r.provider_user_id) === String(externalId)))) return false;
    // Real account guard 3: no other provider column filled on the users row.
    const ghost = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(ghostUserId).first();
    if (!ghost) return false;
    // `email` is always populated (a synthetic @login.nightops.app key for provider-only ghosts), so it is not a real-account guard.
    const otherCols: Array<keyof typeof PROVIDER_COL> = (Object.keys(PROVIDER_COL) as Array<keyof typeof PROVIDER_COL>).filter((p) => p !== provider && p !== 'email');
    if (otherCols.some((p) => ghost[PROVIDER_COL[p]])) return false;
    const chatId = provider === 'telegram' && ghost.telegram_chat_id ? String(ghost.telegram_chat_id) : '';
    await env.DB.batch([
      env.DB.prepare('UPDATE user_identities SET user_id = ?1, email = COALESCE(?2, email), display_name = COALESCE(?3, display_name) WHERE provider = ?4 AND provider_user_id = ?5')
        .bind(targetUserId, cleanEmail || null, cleanName || null, provider, externalId),
      env.DB.prepare('UPDATE user_sessions SET user_id = ?1 WHERE user_id = ?2').bind(targetUserId, ghostUserId),
      env.DB.prepare(`UPDATE users SET ${PROVIDER_COL[provider]} = COALESCE(NULLIF(${PROVIDER_COL[provider]}, ''), ?2)${chatId ? ', telegram_chat_id = COALESCE(telegram_chat_id, ?3)' : ''} WHERE id = ?1`)
        .bind(...(chatId ? [targetUserId, externalId, chatId] : [targetUserId, externalId])),
      env.DB.prepare('DELETE FROM users WHERE id = ?1').bind(ghostUserId),
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function upsertUserBy(env: Env, provider: Provider, externalId: string, name: string, email?: string, opts: { verifiedEmail?: boolean; linkUserId?: string } = {}): Promise<any> {
  const cleanName = (name || '').trim().slice(0, 40) || (provider === 'telegram' ? 'Telegram foydalanuvchi' : provider === 'kakao' ? 'Kakao foydalanuvchi' : 'NightOps user');
  const cleanEmail = email ? String(email).trim().toLowerCase() : '';
  const col = PROVIDER_COL[provider];

  // 1) Explicit link from an already signed-in user → attach this provider to THAT user.
  if (opts.linkUserId) {
    const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(opts.linkUserId).first();
    if (!target) return null;
    const owned = await env.DB.prepare('SELECT user_id FROM user_identities WHERE provider = ?1 AND provider_user_id = ?2').bind(provider, externalId).first();
    let ownerId = owned?.user_id ? String(owned.user_id) : '';
    if (!ownerId) {
      // Legacy rows keep the provider id on the users table only.
      const legacy = await env.DB.prepare(`SELECT id FROM users WHERE ${col} = ?1 LIMIT 1`).bind(externalId).first().catch(() => null);
      if (legacy?.id) ownerId = String(legacy.id);
    }
    if (ownerId && ownerId !== String(target.id)) {
      // One person, one account: if the provider login was auto-created as a provider-only ghost
      // (e.g. a Telegram sign-in that made a fresh account earlier), fold that ghost into THIS account
      // instead of failing with a conflict. Real accounts (operational sessions or other identities) stay untouched.
      const folded = await foldProviderOnlyAccount(env, ownerId, String(target.id), provider, externalId, cleanName, cleanEmail);
      if (!folded) return null; // belongs to a different, real account
    }
    await ensureIdentity(env, target.id, provider, externalId, cleanEmail || null, cleanName);
    const patchCol = target[col] ? '' : `, ${col} = ?2`;
    if (patchCol) await env.DB.prepare(`UPDATE users SET ${col} = ?2 WHERE id = ?1 AND (${col} IS NULL OR ${col} = '')`).bind(target.id, externalId).run();
    if (isFakeEmail(target.email) && cleanEmail) {
      await env.DB.prepare('UPDATE users SET email = ?2 WHERE id = ?1 AND (email LIKE ?3 OR email IS NULL)').bind(target.id, cleanEmail, `%${FAKE_EMAIL_SUFFIX}`).run();
    }
    return env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(target.id).first();
  }

  // 2) Returning provider identity (or legacy users column) → same user.
  const known = await findUserByIdentity(env, provider, externalId);
  if (known) {
    await ensureIdentity(env, known.id, provider, externalId, cleanEmail || known.email, cleanName, known.created_at || nowMs());
    if (!known[col]) await env.DB.prepare(`UPDATE users SET ${col} = ?2 WHERE id = ?1`).bind(known.id, externalId).run();
    if (isFakeEmail(known.email) && cleanEmail) await env.DB.prepare('UPDATE users SET email = ?2 WHERE id = ?1').bind(known.id, cleanEmail).run();
    return env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(known.id).first();
  }

  // 3) Auto-link by VERIFIED email (Google verified email / Kakao verified email) → one person, one account.
  if (cleanEmail && opts.verifiedEmail) {
    const byIdentityEmail = await env.DB.prepare('SELECT u.* FROM user_identities i JOIN users u ON u.id = i.user_id WHERE lower(i.email) = ?1 ORDER BY u.created_at ASC LIMIT 1').bind(cleanEmail).first();
    const byUserEmail = byIdentityEmail || await env.DB.prepare('SELECT * FROM users WHERE lower(email) = ?1 LIMIT 1').bind(cleanEmail).first();
    if (byUserEmail) {
      await ensureIdentity(env, byUserEmail.id, provider, externalId, cleanEmail, cleanName, nowMs());
      if (!byUserEmail[col]) await env.DB.prepare(`UPDATE users SET ${col} = ?2 WHERE id = ?1`).bind(byUserEmail.id, externalId).run();
      return env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(byUserEmail.id).first();
    }
  }

  // 4) Brand-new account.
  const id = uid('us');
  const finalEmail = cleanEmail || `${provider}_${externalId}${FAKE_EMAIL_SUFFIX}`;
  await env.DB.prepare('INSERT INTO users (id, email, name, via, google_id, kakao_id, telegram_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)')
    .bind(id, finalEmail, cleanName, provider,
      provider === 'google' ? externalId : null,
      provider === 'kakao' ? externalId : null,
      provider === 'telegram' ? externalId : null,
      nowMs()).run();
  await ensureIdentity(env, id, provider, externalId, cleanEmail || null, cleanName, nowMs());
  return env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(id).first();
}

async function latestOpsSessionForUser(env: Env, userId: string): Promise<any | null> {
  // Real accounts only: never resume a demo session or a workspace created by the demo generator.
  return env.DB.prepare(
    "SELECT s.* FROM sessions s JOIN companies c ON c.id = s.company_id WHERE s.user_id = ? AND s.demo = 0 AND COALESCE(c.preset_key, '') <> 'demo' ORDER BY s.created_at DESC LIMIT 1",
  ).bind(userId).first();
}

function publicUser(u: any) {
  return { id: u.id, name: u.name || '', email: isFakeEmail(u.email) ? '' : u.email || '', via: u.via || '' };
}

async function publicUserWithIdentities(env: Env, u: any) {
  return { ...publicUser(u), identities: await identitiesForUser(env, u.id).catch(() => []) };
}

/** Read the optional link nonce from OAuth state (third segment) and validate it. */
async function resolveLinkUserId(env: Env, state: string | null, provider: Provider): Promise<string | null> {
  const parts = String(state || '').split('.');
  if (parts.length < 3 || !parts[2]) return null;
  try {
    const nonce = unb64url(parts[2]);
    const row = await env.DB.prepare('SELECT * FROM identity_link_codes WHERE nonce = ?1').bind(nonce).first();
    if (!row) return null;
    if (row.provider !== provider) return null;
    if (Number(row.created_at) < nowMs() - 10 * 60_000) return null;
    await env.DB.prepare('DELETE FROM identity_link_codes WHERE nonce = ?1').bind(nonce).run();
    return String(row.user_id);
  } catch { return null; }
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

/* Sign-up role chosen on the Auth screen before OAuth (Worker · Ishchi / Manager · Menejer).
 * Carried in a short-lived HttpOnly cookie scoped to /api/auth and echoed back on the redirect
 * (`?signup_role=…`) so a brand-new user lands directly in that role's setup after OAuth. */
const SIGNUP_ROLE_COOKIE = 'np_signup_oauth_role';
function signupRoleCookie(role: string, request: Request): string | null {
  if (role !== 'worker' && role !== 'manager') return null;
  const secure = new URL(request.url).protocol === 'https:' ? ' Secure' : '';
  return `${SIGNUP_ROLE_COOKIE}=${role}; Path=/api/auth; Max-Age=900; HttpOnly; SameSite=Lax;${secure}`;
}
function clearSignupRoleCookie(): string {
  return `${SIGNUP_ROLE_COOKIE}=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Lax`;
}
function signupRoleFromRequest(request: Request): '' | 'worker' | 'manager' {
  const cookie = (request.headers.get('Cookie') || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(`${SIGNUP_ROLE_COOKIE}=`));
  const v = cookie ? cookie.slice(SIGNUP_ROLE_COOKIE.length + 1) : '';
  return v === 'worker' || v === 'manager' ? v : '';
}
const validSignupRole = (v: unknown): '' | 'worker' | 'manager' => (v === 'worker' || v === 'manager' ? v : '');

/* ── v3.0.13: Email 6-digit sign-in / link codes ──────────────────────────── */
export function normaliseEmail(raw: unknown): string | null {
  const e = String(raw ?? '').trim().toLowerCase();
  if (!e || e.length > 254) return null;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e)) return null;
  if (e.endsWith(FAKE_EMAIL_SUFFIX)) return null;
  return e;
}

export function generateEmailCode(): string {
  const range = 1_000_000;
  const cutoff = Math.floor(0x1_0000_0000 / range) * range;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0]! < cutoff) return String(buf[0]! % range).padStart(6, '0');
  }
}

const emailCodeHash = (secret: string, email: string, code: string) => sha256Hex(`${secret}:nightops-email:${email}:${code}`);

type EmailPurpose = 'login' | 'link';

async function issueEmailCode(
  env: Env,
  opts: { email: string; purpose: EmailPurpose; userId?: string; ip: string },
): Promise<{ ok: true; code: string } | { ok: false; reason: 'rate_limited'; retryAfterMs: number }> {
  const secret = env.SESSION_SECRET || 'nightops-email-fallback';
  const now = nowMs();
  const mine = await env.DB.prepare('SELECT created_at FROM email_codes WHERE email = ?1 AND purpose = ?2 ORDER BY created_at DESC LIMIT 1')
    .bind(opts.email, opts.purpose).first().catch(() => null);
  if (mine && now - Number(mine.created_at) < EMAIL_RESEND_GAP_MS) {
    return { ok: false, reason: 'rate_limited', retryAfterMs: EMAIL_RESEND_GAP_MS - (now - Number(mine.created_at)) };
  }
  const perEmail = await env.DB.prepare('SELECT COUNT(*) AS n, MIN(created_at) AS first FROM email_codes WHERE email = ?1 AND created_at > ?2')
    .bind(opts.email, now - 3_600_000).first().catch(() => null);
  if (perEmail && Number(perEmail.n) >= EMAIL_HOURLY_PER_EMAIL) {
    return { ok: false, reason: 'rate_limited', retryAfterMs: 3_600_000 - (now - Number(perEmail.first)) };
  }
  const perIp = await env.DB.prepare('SELECT COUNT(*) AS n, MIN(created_at) AS first FROM email_codes WHERE ip = ?1 AND created_at > ?2')
    .bind(opts.ip, now - 3_600_000).first().catch(() => null);
  if (perIp && Number(perIp.n) >= EMAIL_HOURLY_PER_IP) {
    return { ok: false, reason: 'rate_limited', retryAfterMs: 3_600_000 - (now - Number(perIp.first)) };
  }
  const code = generateEmailCode();
  await env.DB.prepare(
    `INSERT INTO email_codes (id, email, code_hash, purpose, user_id, attempts, expires_at, created_at, ip)
     VALUES (?1,?2,?3,?4,?5,0,?6,?7,?8)`,
  ).bind(uid('ec'), opts.email, await emailCodeHash(secret, opts.email, code), opts.purpose, opts.userId ?? null, now + EMAIL_CODE_TTL_MS, now, opts.ip).run();
  await env.DB.prepare('DELETE FROM email_codes WHERE expires_at < ?1').bind(now - 86_400_000).run().catch(() => undefined);
  return { ok: true, code };
}

type EmailVerifyOutcome = 'ok' | 'invalid' | 'expired';

async function verifyEmailCode(
  env: Env,
  opts: { email: string; code: string; purpose: EmailPurpose; userId?: string },
): Promise<EmailVerifyOutcome> {
  if (!/^\d{6}$/.test(opts.code)) return 'invalid';
  const secret = env.SESSION_SECRET || 'nightops-email-fallback';
  const now = nowMs();
  const row = await env.DB.prepare(
    `SELECT id, code_hash, attempts, expires_at, user_id, consumed_at FROM email_codes
     WHERE email = ?1 AND purpose = ?2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1`,
  ).bind(opts.email, opts.purpose).first().catch(() => null);
  if (!row) return 'expired';
  if (Number(row.expires_at) < now) return 'expired';
  if (row.user_id && String(row.user_id) !== String(opts.userId ?? '')) return 'expired';
  const reserved = await env.DB.prepare(
    'UPDATE email_codes SET attempts = attempts + 1 WHERE id = ?1 AND consumed_at IS NULL AND attempts < ?2 AND expires_at > ?3',
  ).bind(row.id, EMAIL_MAX_ATTEMPTS, now).run().catch(() => null);
  if (Number((reserved as any)?.meta?.changes ?? 0) !== 1) return 'expired';
  if (!safeEqual(await emailCodeHash(secret, opts.email, opts.code), String(row.code_hash))) return 'invalid';
  const consumed = await env.DB.prepare('UPDATE email_codes SET consumed_at = ?1 WHERE id = ?2 AND consumed_at IS NULL').bind(now, row.id).run().catch(() => null);
  if (Number((consumed as any)?.meta?.changes ?? 0) !== 1) return 'invalid';
  return 'ok';
}

/** The account (if any) that already owns this real email address. */
async function emailOwner(env: Env, email: string): Promise<any | null> {
  const byIdent = await env.DB.prepare(
    "SELECT u.* FROM user_identities i JOIN users u ON u.id = i.user_id WHERE i.provider = 'email' AND i.provider_user_id = ?1 LIMIT 1",
  ).bind(email).first().catch(() => null);
  if (byIdent) return byIdent;
  const byUser = await env.DB.prepare('SELECT * FROM users WHERE lower(email) = ?1 LIMIT 1').bind(email).first().catch(() => null);
  return byUser || null;
}

/* ── v3.0.13: one-time Telegram app-open handoff (5-minute signed token) ───── */
const tgOpenSign = (secret: string, payload: string) => {
  // HMAC-SHA256 hex truncated to 32 chars, same primitive as the uid cookie signature.
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    .then((key) => crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`tgopen:${payload}`)))
    .then((sig) => Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32));
};

export async function signTgOpenPayload(secret: string, payload: string): Promise<string> {
  return tgOpenSign(secret, payload);
}

export async function verifyTgOpenSig(secret: string, payload: string, sig: string): Promise<boolean> {
  if (!secret || !sig) return false;
  return safeEqual(sig, await tgOpenSign(secret, payload));
}

export function tgOpenUrl(base: string, token: string): string {
  return `${String(base).replace(/\/$/, '')}/?tg_open=${encodeURIComponent(token)}`;
}

async function mintTgOpenUrl(env: Env, base: string, userId: string): Promise<string> {
  const nonce = randomToken(18).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  const exp = nowMs() + TG_OPEN_TTL_MS;
  const payload = `${userId}.${exp}.${nonce}`;
  const sig = await tgOpenSign(env.SESSION_SECRET || '', payload);
  await env.DB.prepare('DELETE FROM tg_open_tokens WHERE expires_at < ?1').bind(nowMs() - 86_400_000).run().catch(() => undefined);
  await env.DB.prepare('INSERT INTO tg_open_tokens (nonce, user_id, expires_at, created_at) VALUES (?1,?2,?3,?4)')
    .bind(nonce, userId, exp, nowMs()).run();
  return tgOpenUrl(base, `${payload}.${sig}`);
}

async function consumeTgOpenToken(env: Env, raw: string): Promise<string | null> {
  const parts = String(raw || '').split('.');
  if (parts.length !== 4) return null;
  const [userId, expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!userId || !nonce || !Number.isFinite(exp) || exp <= nowMs()) return null;
  if (!env.SESSION_SECRET) return null;
  if (!(await verifyTgOpenSig(env.SESSION_SECRET, `${userId}.${expStr}.${nonce}`, sig))) return null;
  const row = await env.DB.prepare('SELECT nonce, user_id, expires_at, consumed_at FROM tg_open_tokens WHERE nonce = ?1').bind(nonce).first().catch(() => null);
  if (!row || String(row.user_id) !== String(userId) || Number(row.expires_at) <= nowMs() || row.consumed_at) return null;
  const consumed = await env.DB.prepare('UPDATE tg_open_tokens SET consumed_at = ?2 WHERE nonce = ?1 AND consumed_at IS NULL').bind(nonce, nowMs()).run().catch(() => null);
  if (Number((consumed as any)?.meta?.changes ?? 0) !== 1) return null;
  return String(userId);
}

/** Delete-account confirmation: the real account email, or the word O‘CHIRISH / 삭제 for provider-only accounts. */
export function isAccountDeleteConfirm(raw: unknown, realEmail: string): boolean {
  const typed = String(raw ?? '').trim().toLowerCase();
  if (realEmail) return typed === realEmail.trim().toLowerCase();
  const word = typed.replace(/[\u2018\u2019\u02bb'`\u00b4]/g, "'").replace(/\s+/g, '');
  return ['ochirish', "o'chirish", 'delete', '삭제'].includes(word);
}

function originOfState(state: string): string {
  const encoded = String(state || '').split('.')[1];
  if (!encoded) return '';
  try {
    const raw = unb64url(encoded);
    // Strict allowlist: never follow a state origin outside nightops.useclasspilot.com (local dev ok).
    if (!isAllowedAuthOrigin(raw)) return '';
    return new URL(raw).origin;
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
      email: mailConfigured(env),
      demo: true,
      version: VERSION,
    });
  }

  /* ── v3: link another provider into the signed-in account ── */
  if (path === '/api/auth/identities' && request.method === 'GET') {
    const user = await authUser(env, request);
    if (!user) return err('unauthorized', 401, 'no_user');
    const identities = await identitiesForUser(env, user.id);
    return json({ ok: true, identities, providers: { google: googleConfigured(env), kakao: kakaoConfigured(env), telegram: Boolean(env.TELEGRAM_BOT_TOKEN), email: mailConfigured(env) } });
  }

  /* ── v3.0.13: 6-digit Email sign-in ── */
  if (path === '/api/auth/email/start' && request.method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const email = normaliseEmail(body?.email);
    if (!email) return err('Enter a valid email address.', 400, 'bad_email');
    if (!mailConfigured(env)) return err('Email codes are not configured on this server yet.', 503, 'mail_not_configured');
    const issued = await issueEmailCode(env, { email, purpose: 'login', ip: clientIp(request) });
    if (!issued.ok) return json({ ok: false, error: 'rate_limited', code: 'rate_limited', retryAfterMs: issued.retryAfterMs }, 429);
    const mail = await sendMail(env, { to: email, ...verificationCodeEmail(issued.code, 'login') });
    if (!mail.ok) return err('The code could not be sent. Try again.', 500, mail.reason);
    return json({ ok: true, ttlMinutes: 10, via: mail.via });
  }

  if (path === '/api/auth/email/verify' && request.method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const email = normaliseEmail(body?.email);
    const code = String(body?.code || '').trim();
    if (!email || !/^\d{6}$/.test(code)) return err('Enter the 6-digit code.', 400, 'invalid_code');
    const outcome = await verifyEmailCode(env, { email, code, purpose: 'login' });
    if (outcome !== 'ok') return err(outcome === 'expired' ? 'That code is wrong or has expired.' : 'That code is wrong.', 401, outcome === 'expired' ? 'code_expired' : 'invalid_code');
    const name = String(body?.name || '').trim().slice(0, 40);
    const user = await upsertUserBy(env, 'email', email, name || email.split('@')[0], email, { verifiedEmail: true });
    if (!user) return err('sign-in failed', 500, 'email_login_failed');
    const token = await openLoginSession(env, user.id);
    const ops = await latestOpsSessionForUser(env, user.id);
    const res = json({ ok: true, status: 'done', token, user: await publicUserWithIdentities(env, user), state: ops ? await buildState(env, ops) : null });
    res.headers.append('Set-Cookie', await uidCookieHeader(env, request, user.id));
    return res;
  }

  /* ── v3.0.13: link a real verified email to the signed-in account ── */
  if (path === '/api/auth/link/email/start' && request.method === 'POST') {
    const user = await authUser(env, request);
    if (!user) return err('unauthorized', 401, 'no_user');
    const body: any = await request.json().catch(() => ({}));
    const email = normaliseEmail(body?.email);
    if (!email) return err('Enter a valid email address.', 400, 'bad_email');
    if (!mailConfigured(env)) return err('Email codes are not configured on this server yet.', 503, 'mail_not_configured');
    const owner = await emailOwner(env, email);
    if (owner && String(owner.id) === String(user.id)) {
      const identities = await identitiesForUser(env, user.id);
      return json({ ok: true, already_linked: true, email, identities });
    }
    if (owner && String(owner.id) !== String(user.id)) return err('This email already belongs to another NightOps account.', 409, 'email_taken');
    const issued = await issueEmailCode(env, { email, purpose: 'link', userId: user.id, ip: clientIp(request) });
    if (!issued.ok) return json({ ok: false, error: 'rate_limited', code: 'rate_limited', retryAfterMs: issued.retryAfterMs }, 429);
    const mail = await sendMail(env, { to: email, ...verificationCodeEmail(issued.code, 'link') });
    if (!mail.ok) return err('The code could not be sent. Try again.', 500, mail.reason);
    return json({ ok: true, ttlMinutes: 10, via: mail.via, email });
  }

  if (path === '/api/auth/link/email/verify' && request.method === 'POST') {
    const user = await authUser(env, request);
    if (!user) return err('unauthorized', 401, 'no_user');
    const body: any = await request.json().catch(() => ({}));
    const email = normaliseEmail(body?.email);
    const code = String(body?.code || '').trim();
    if (!email || !/^\d{6}$/.test(code)) return err('Enter the 6-digit code.', 400, 'invalid_code');
    const outcome = await verifyEmailCode(env, { email, code, purpose: 'link', userId: user.id });
    if (outcome !== 'ok') return err(outcome === 'expired' ? 'That code is wrong or has expired.' : 'That code is wrong.', 401, outcome === 'expired' ? 'code_expired' : 'invalid_code');
    const owner = await emailOwner(env, email);
    if (owner && String(owner.id) !== String(user.id)) return err('This email already belongs to another NightOps account.', 409, 'email_taken');
    await ensureIdentity(env, user.id, 'email', email, email, user.name || email.split('@')[0]);
    if (isFakeEmail(user.email)) {
      await env.DB.prepare('UPDATE users SET email = ?2 WHERE id = ?1 AND (email IS NULL OR email = \'\' OR email LIKE ?3)')
        .bind(user.id, email, `%${FAKE_EMAIL_SUFFIX}`).run();
    }
    const fresh = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(user.id).first();
    const res = json({ ok: true, email, user: await publicUserWithIdentities(env, fresh || user), identities: await identitiesForUser(env, user.id) });
    res.headers.append('Set-Cookie', await uidCookieHeader(env, request, user.id));
    return res;
  }

  /* ── v3.0.13: Telegram → app handoff (one-time token, 5-minute TTL) ── */
  if (path === '/api/auth/telegram-open' && request.method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    const userId = await consumeTgOpenToken(env, String(body?.token || ''));
    if (!userId) return err('This open link is expired or already used.', 401, 'expired_token');
    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(userId).first();
    if (!user) return err('This open link is expired or already used.', 401, 'expired_token');
    const token = await openLoginSession(env, user.id);
    const ops = await latestOpsSessionForUser(env, user.id);
    const res = json({ ok: true, token, user: await publicUserWithIdentities(env, user), state: ops ? await buildState(env, ops) : null });
    res.headers.append('Set-Cookie', await uidCookieHeader(env, request, user.id));
    return res;
  }

  if (path === '/api/auth/telegram-open-link' && request.method === 'POST') {
    const user = await authUser(env, request);
    if (!user) return err('unauthorized', 401, 'no_user');
    const url = await mintTgOpenUrl(env, appBase(env, request), user.id);
    return json({ ok: true, url, expiresInMs: TG_OPEN_TTL_MS });
  }

  if (path === '/api/auth/link/start' && request.method === 'POST') {
    const user = await authUser(env, request);
    if (!user) return err('unauthorized', 401, 'no_user');
    const body: any = await request.json().catch(() => ({}));
    const provider = String(body.provider || '').toLowerCase() as Provider;
    if (!['google', 'kakao', 'telegram'].includes(provider)) return err('unsupported provider', 400, 'bad_provider');
    const identities = await identitiesForUser(env, user.id);
    if (identities.some((i) => i.provider === provider)) return json({ ok: true, provider, already_linked: true });
    const from = appBase(env, request);
    if (provider === 'google' || provider === 'kakao') {
      if (provider === 'google' && !googleConfigured(env)) return err('Google sign-in is not configured on this server.', 503, 'google_not_configured');
      if (provider === 'kakao' && !kakaoConfigured(env)) return err('Kakao sign-in is not configured on this server.', 503, 'kakao_not_configured');
      const linkNonce = randomToken(18).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
      await env.DB.prepare('DELETE FROM identity_link_codes WHERE created_at < ?1').bind(nowMs() - 15 * 60_000).run().catch(() => undefined);
      await env.DB.prepare('INSERT INTO identity_link_codes (nonce, user_id, provider, created_at) VALUES (?1,?2,?3,?4)').bind(linkNonce, user.id, provider, nowMs()).run();
      return json({ ok: true, provider, url: `${from}/api/auth/${provider}?from=${encodeURIComponent(from)}&link=${encodeURIComponent(linkNonce)}`, link_nonce: linkNonce });
    }
    // Telegram: create a login code bound to this user; /start login_<code> in the bot links it.
    if (!env.TELEGRAM_BOT_TOKEN) return err('Telegram bot is not configured on this server.', 503, 'telegram_not_configured');
    await env.DB.prepare('DELETE FROM telegram_login_codes WHERE created_at < ?1').bind(nowMs() - TELEGRAM_LOGIN_TTL_MS).run().catch(() => undefined);
    const code = `login_${randomToken(18).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
    await env.DB.prepare('INSERT INTO telegram_login_codes (code, status, user_id, session_token, created_at, link_user_id) VALUES (?1,?2,NULL,NULL,?3,?4)')
      .bind(code, 'pending', nowMs(), user.id).run();
    return json({ ok: true, provider, code, deepLink: `https://t.me/${telegramBotUsername(env)}?start=${code}`, botUsername: telegramBotUsername(env), expiresInMs: TELEGRAM_LOGIN_TTL_MS });
  }

  /* ── Google OAuth 2.0 ── */
  if (path === '/api/auth/google' && request.method === 'GET') {
    if (!googleConfigured(env)) return err('Google sign-in is not configured on this server.', 503, 'google_not_configured');
    const from = originOfState(`x.${b64url(url.searchParams.get('from') || '')}`) || appBase(env, request);
    const nonce = crypto.randomUUID().replace(/-/g, '');
    let linkSuffix = '';
    const linkNonce = url.searchParams.get('link') || '';
    if (linkNonce) {
      const lr = await env.DB.prepare('SELECT * FROM identity_link_codes WHERE nonce = ?1 AND provider = ?2').bind(linkNonce, 'google').first().catch(() => null);
      if (lr && Number(lr.created_at) > nowMs() - 15 * 60_000) linkSuffix = `.${b64url(linkNonce)}`;
    }
    if (!linkSuffix) {
      // Active session (signed-in hint cookie or bearer) → link Google to THAT account, never a duplicate.
      const active = (await authUserFromCookie(env, request).catch(() => null)) || (await authUser(env, request).catch(() => null));
      if (active?.id) linkSuffix = `.${b64url(await mintLinkNonce(env, active.id, 'google'))}`;
    }
    const state = `${nonce}.${b64url(from)}${linkSuffix}`;
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.searchParams.set('client_id', env.GOOGLE_CLIENT_ID!);
    u.searchParams.set('redirect_uri', googleRedirectUri(env, request));
    u.searchParams.set('response_type', 'code');
    u.searchParams.set('scope', 'openid email profile');
    u.searchParams.set('state', state);
    u.searchParams.set('prompt', 'select_account');
    const res = redirect(u.toString());
    res.headers.append('Set-Cookie', stateCookie(state, request));
    const roleCookie = signupRoleCookie(validSignupRole(url.searchParams.get('role')), request);
    if (roleCookie) res.headers.append('Set-Cookie', roleCookie);
    return res;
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
      const activeCookie = await authUserFromCookie(env, request).catch(() => null);
      const linkUserId = (await resolveLinkUserId(env, state, 'google')) || activeCookie?.id || null;
      const verifiedEmail = claims.email_verified === true || claims.email_verified === 'true';
      const user = await upsertUserBy(env, 'google', String(claims.sub), name, String(claims.email || '').toLowerCase(), { verifiedEmail, linkUserId: linkUserId || undefined });
      if (!user) return withCookies(redirect(new URL('/?linked=conflict', appOrigin).toString()), [clearStateCookie(), clearSignupRoleCookie()]);
      if (linkUserId) return withCookies(redirect(new URL(`/?linked=google`, appOrigin).toString()), [clearStateCookie(), clearSignupRoleCookie(), await uidCookieHeader(env, request, user.id)]);
      const token = await openLoginSession(env, user.id);
      const signupRole = signupRoleFromRequest(request);
      const done = new URL('/?auth=ok', appOrigin);
      done.searchParams.set('token', token);
      if (signupRole) done.searchParams.set('signup_role', signupRole);
      return withCookies(redirect(done.toString()), [clearStateCookie(), clearSignupRoleCookie(), await uidCookieHeader(env, request, user.id)]);
    } catch {
      return back('exchange');
    }
  }

  /* ── KakaoTalk OAuth 2.0 ── */
  if (path === '/api/auth/kakao' && request.method === 'GET') {
    if (!kakaoConfigured(env)) return err('Kakao sign-in is not configured on this server.', 503, 'kakao_not_configured');
    const from = originOfState(`x.${b64url(url.searchParams.get('from') || '')}`) || appBase(env, request);
    const nonce = crypto.randomUUID().replace(/-/g, '');
    let linkSuffix = '';
    const linkNonce = url.searchParams.get('link') || '';
    if (linkNonce) {
      const lr = await env.DB.prepare('SELECT * FROM identity_link_codes WHERE nonce = ?1 AND provider = ?2').bind(linkNonce, 'kakao').first().catch(() => null);
      if (lr && Number(lr.created_at) > nowMs() - 15 * 60_000) linkSuffix = `.${b64url(linkNonce)}`;
    }
    if (!linkSuffix) {
      const active = (await authUserFromCookie(env, request).catch(() => null)) || (await authUser(env, request).catch(() => null));
      if (active?.id) linkSuffix = `.${b64url(await mintLinkNonce(env, active.id, 'kakao'))}`;
    }
    const state = `${nonce}.${b64url(from)}${linkSuffix}`;
    const u = new URL('https://kauth.kakao.com/oauth/authorize');
    u.searchParams.set('client_id', kakaoClientId(env));
    u.searchParams.set('redirect_uri', kakaoRedirectUri(env, request));
    u.searchParams.set('response_type', 'code');
    // Only scopes enabled on the NightOps Kakao app's 동의항목 (profile_nickname required, profile_image optional).
    // Requesting account_email here fails with KOE205 because the app is not a business app.
    u.searchParams.set('scope', 'profile_nickname profile_image');
    u.searchParams.set('state', state);
    const res = redirect(u.toString());
    res.headers.append('Set-Cookie', stateCookie(state, request));
    const roleCookie = signupRoleCookie(validSignupRole(url.searchParams.get('role')), request);
    if (roleCookie) res.headers.append('Set-Cookie', roleCookie);
    return res;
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
      const kEmail = String(p.kakao_account?.email || '').trim().toLowerCase();
      const kVerified = p.kakao_account?.is_email_verified === true || p.kakao_account?.is_email_valid === true;
      const activeCookie = await authUserFromCookie(env, request).catch(() => null);
      const linkUserId = (await resolveLinkUserId(env, state, 'kakao')) || activeCookie?.id || null;
      const user = await upsertUserBy(env, 'kakao', id, name, kEmail || undefined, { verifiedEmail: kVerified && !!kEmail, linkUserId: linkUserId || undefined });
      if (!user) return withCookies(redirect(new URL('/?linked=conflict', appOrigin).toString()), [clearStateCookie(), clearSignupRoleCookie()]);
      if (linkUserId) return withCookies(redirect(new URL(`/?linked=kakao`, appOrigin).toString()), [clearStateCookie(), clearSignupRoleCookie(), await uidCookieHeader(env, request, user.id)]);
      const token = await openLoginSession(env, user.id);
      const signupRole = signupRoleFromRequest(request);
      const done = new URL('/?auth=ok', appOrigin);
      done.searchParams.set('token', token);
      if (signupRole) done.searchParams.set('signup_role', signupRole);
      return withCookies(redirect(done.toString()), [clearStateCookie(), clearSignupRoleCookie(), await uidCookieHeader(env, request, user.id)]);
    } catch {
      return back('exchange');
    }
  }

  /* ── 1-tap native Telegram app sign-in ── */
  if (path === '/api/auth/telegram-init' && (request.method === 'POST' || request.method === 'GET')) {
    if (!env.TELEGRAM_BOT_TOKEN) return json({ ok: false, code: 'telegram_not_configured', message: 'Telegram sign-in is not configured on this server.' });
    await env.DB.prepare('DELETE FROM telegram_login_codes WHERE created_at < ?1').bind(nowMs() - TELEGRAM_LOGIN_TTL_MS).run().catch(() => undefined);
    const code = `login_${randomToken(18).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
    const linkUser = (await authUser(env, request).catch(() => null)) || (await authUserFromCookie(env, request).catch(() => null));
    await env.DB.prepare('INSERT INTO telegram_login_codes (code, status, user_id, session_token, created_at, link_user_id) VALUES (?1,?2,NULL,NULL,?3,?4)')
      .bind(code, 'pending', nowMs(), linkUser?.id ?? null).run();
    const body: any = await request.json().catch(() => ({}));
    const role = validSignupRole(body?.role ?? url.searchParams.get('role'));
    const res = json({ ok: true, code, link: Boolean(linkUser), deepLink: `https://t.me/${telegramBotUsername(env)}?start=${code}`, botUsername: telegramBotUsername(env), expiresInMs: TELEGRAM_LOGIN_TTL_MS });
    const roleCookie = signupRoleCookie(role, request);
    if (roleCookie) res.headers.append('Set-Cookie', roleCookie);
    return res;
  }

  if (path === '/api/auth/telegram-poll' && request.method === 'GET') {
    const code = String(url.searchParams.get('code') || '').slice(0, 80);
    const taken = await telegramLoginTake(env, code);
    if (taken.status !== 'done') return json({ ok: true, status: taken.status });
    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(taken.userId).first();
    if (!user) return json({ ok: true, status: 'expired' });
    const ops = await latestOpsSessionForUser(env, user.id);
    const signupRole = signupRoleFromRequest(request);
    const payload = {
      ok: true, status: 'done', token: taken.token || undefined, linked: !taken.token, user: await publicUserWithIdentities(env, user),
      state: ops ? await buildState(env, ops) : null,
      signup_role: signupRole || undefined,
    };
    const res = json(payload);
    if (taken.token) res.headers.append('Set-Cookie', await uidCookieHeader(env, request, user.id));
    if (signupRole) res.headers.append('Set-Cookie', clearSignupRoleCookie());
    return res;
  }

  /* ── session check / logout ── */
  if (path === '/api/auth/me' && request.method === 'GET') {
    const user = await authUser(env, request);
    if (!user) return err('unauthorized', 401, 'no_user');
    const ops = await latestOpsSessionForUser(env, user.id);
    const res = json({ ok: true, user: await publicUserWithIdentities(env, user), state: ops ? await buildState(env, ops) : null });
    if (env.SESSION_SECRET) res.headers.append('Set-Cookie', await uidCookieHeader(env, request, user.id));
    return res;
  }

  if (path === '/api/auth/logout' && request.method === 'POST') {
    const h = request.headers.get('Authorization') || '';
    const raw = h.toLowerCase().startsWith('bearer ') ? h.slice(7).trim() : (request.headers.get('x-np-auth') || '').trim();
    if (raw) await env.DB.prepare('DELETE FROM user_sessions WHERE token_hash = ?1').bind(await sha256Hex(raw)).run();
    const res = json({ ok: true });
    res.headers.append('Set-Cookie', clearUidCookieHeader());
    return res;
  }

  /* ── v3.0.13: real account termination — deletes the person, not a flag ── */
  if (path === '/api/auth/account' && request.method === 'DELETE') {
    const user = await authUser(env, request);
    if (!user) return err('unauthorized', 401, 'no_user');
    const body: any = await request.json().catch(() => ({}));
    const real = isFakeEmail(user.email) ? '' : String(user.email || '').trim().toLowerCase();
    if (!isAccountDeleteConfirm(body?.confirm, real)) return err('Confirmation does not match.', 400, 'confirm_required');
    const userId = String(user.id);
    // 1) R2 photos uploaded by this person's sessions (bytes first, then the register rows below).
    const sessRows = await env.DB.prepare('SELECT id FROM sessions WHERE user_id = ?1').bind(userId).all().catch(() => ({ results: [] }));
    const ownedSessions: string[] = (sessRows.results || []).map((r: any) => String(r.id));
    if (ownedSessions.length) {
      const ph = await env.DB.prepare(`SELECT r2_key FROM job_photos WHERE uploaded_by IN (${inPlaceholders(ownedSessions.length)})`)
        .bind(...ownedSessions).all().catch(() => ({ results: [] }));
      const keys: string[] = (ph.results || []).map((r: any) => String(r.r2_key || '')).filter(Boolean);
      for (const chunk of chunkArr(keys, 100)) {
        try { await env.PHOTOS.delete(chunk); } catch { /* best-effort bytes removal; D1 rows still go */ }
      }
    }
    // 2) One atomic batch: every row keyed by the person, their identities, sessions, sign-in codes and chats.
    const stmts: any[] = [];
    const del = (sql: string, ...binds: any[]) => stmts.push(env.DB.prepare(sql).bind(...binds));
    if (ownedSessions.length) {
      const inS = inPlaceholders(ownedSessions.length);
      del(`DELETE FROM job_photos WHERE uploaded_by IN (${inS})`, ...ownedSessions);
      del(`DELETE FROM messages WHERE from_session_id IN (${inS})`, ...ownedSessions);
      del(`UPDATE jobs SET assigned_worker_id = NULL, assigned_name = NULL WHERE assigned_worker_id IN (${inS})`, ...ownedSessions);
      del(`UPDATE worker_attendance SET worker_name = '—' WHERE session_id IN (${inS})`, ...ownedSessions);
      del(`DELETE FROM ai_messages WHERE session_id IN (${inS})`, ...ownedSessions);
    }
    del('DELETE FROM ai_messages WHERE conversation_id IN (SELECT id FROM ai_conversations WHERE user_key = ?1)', userId);
    del('DELETE FROM ai_conversations WHERE user_key = ?1', userId);
    del('DELETE FROM user_identities WHERE user_id = ?1', userId);
    del('DELETE FROM user_sessions WHERE user_id = ?1', userId);
    del('DELETE FROM identity_link_codes WHERE user_id = ?1', userId);
    del('DELETE FROM telegram_login_codes WHERE user_id = ?1 OR link_user_id = ?1', userId);
    del('DELETE FROM tg_open_tokens WHERE user_id = ?1', userId);
    del('DELETE FROM email_codes WHERE user_id = ?1', userId);
    if (real) del('DELETE FROM email_codes WHERE lower(email) = ?1', real);
    if (user.telegram_chat_id) del('UPDATE sessions SET telegram_chat_id = NULL, telegram_link_token = NULL WHERE telegram_chat_id = ?1', String(user.telegram_chat_id));
    del('DELETE FROM sessions WHERE user_id = ?1', userId);
    del('DELETE FROM users WHERE id = ?1', userId);
    await env.DB.batch(stmts);
    const still = await env.DB.prepare('SELECT id FROM users WHERE id = ?1').bind(userId).first().catch(() => null);
    if (still) return err('Could not delete the account. Try again.', 500, 'delete_failed');
    const res = json({ ok: true, deleted: true, rows: stmts.length });
    res.headers.append('Set-Cookie', clearUidCookieHeader());
    return res;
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

async function telegramSend(env: Env, chatId: string, text: string, keyboard?: any): Promise<boolean> {
  if (!chatId || !env.TELEGRAM_BOT_TOKEN) return false;
  const res = await telegramApi(env, 'sendMessage', {
    chat_id: chatId, text: text.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
  return Boolean(res?.ok);
}

const escHtml = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Register the full slash-command catalog with Telegram once per isolate (UZ default + KO locale). */
let tgMenuSynced = false;
async function syncTelegramCommands(env: Env): Promise<void> {
  if (!env.TELEGRAM_BOT_TOKEN || tgMenuSynced) return;
  tgMenuSynced = true;
  try {
    const a = await telegramApi(env, 'setMyCommands', { commands: tgCommands('uz') });
    const b = await telegramApi(env, 'setMyCommands', { commands: tgCommands('ko'), language_code: 'ko' });
    console.log('tg_setMyCommands', Boolean(a?.ok), Boolean(b?.ok));
  } catch { /* non-fatal */ }
}
const Ltxt = (lang: TgLang, uz: string, ko: string) => (lang === 'ko' ? ko : uz);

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
    // Link-only codes attach Telegram to an already signed-in account and carry no session token —
    // they still report done so the Linked-accounts panel refreshes instead of expiring.
    if (claimedAt && now - claimedAt <= TELEGRAM_LOGIN_GRACE_MS && row.user_id && !row.session_token) {
      return { status: 'done', userId: String(row.user_id), token: '' };
    }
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

type TgCompleteResult = 'ok' | 'expired' | 'used' | 'conflict';

async function completeTelegramLogin(env: Env, code: string, message: any): Promise<TgCompleteResult> {
  const chatId = message?.chat?.id !== undefined ? String(message.chat.id) : '';
  const from = message?.from ?? {};
  const tgId = from?.id !== undefined ? String(from.id) : '';
  if (!chatId || !tgId) return 'used';
  const row = await env.DB.prepare('SELECT status, created_at, link_user_id FROM telegram_login_codes WHERE code = ?1').bind(code).first().catch(() => null);
  if (!row) return 'expired';
  if (String(row.status) !== 'pending') return 'used';
  if (Number(row.created_at) < nowMs() - TELEGRAM_LOGIN_TTL_MS) return 'expired';
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || '';
  const linkUserId = row.link_user_id ? String(row.link_user_id) : '';
  let user: any;
  if (linkUserId) {
    // v3 link flow: attach Telegram to the already signed-in NightOps account (no new account, no new browser token).
    // If this Telegram was auto-created as a provider-only ghost account earlier, upsertUserBy folds it into the target.
    user = await upsertUserBy(env, 'telegram', tgId, name, undefined, { linkUserId });
    if (!user) {
      await env.DB.prepare('DELETE FROM telegram_login_codes WHERE code = ?1').bind(code).run().catch(() => undefined);
      return 'conflict';
    }
    await env.DB.prepare('UPDATE users SET telegram_chat_id = ?1 WHERE id = ?2').bind(chatId, user.id).run();
    await env.DB.prepare("UPDATE telegram_login_codes SET status = 'done', user_id = ?2, session_token = ?3 WHERE code = ?1 AND status = 'pending'")
      .bind(code, user.id, '').run();
    const opsLink = await latestOpsSessionForUser(env, user.id);
    if (opsLink) await env.DB.prepare('UPDATE sessions SET telegram_chat_id = COALESCE(telegram_chat_id, ?1) WHERE id = ?2').bind(chatId, opsLink.id).run();
    const linkLang = tgLang(opsLink?.lang, message.from?.language_code);
    // No raw site link here: a URL button opens Telegram's in-app WebView, which has no session cookie and lands on the landing page.
    // Linking already completes through the poll in the original browser, so just send the person back to it.
    await telegramSend(env, chatId, Ltxt(linkLang,
      '✅ <b>NightOps</b> — Telegram hisobingiz ulandi.\n\n↩️ <b>Ilovaga qayting</b> (Safari yoki ochiq brauzer) — hisob avtomatik ulanadi.\n\nEndi shu bot orqali:\n/next — keyingi mashina\n/done — bajarildi\n/cars 4483 — mashina xotirasi',
      '✅ <b>NightOps</b> — Telegram 계정이 연결되었습니다.\n\n↩️ <b>앱(Safari)으로 돌아가세요</b> — 계정이 자동으로 연결됩니다.\n\n이제 이 봇에서:\n/next — 다음 차량\n/done — 완료 처리\n/cars 4483 — 차량 메모',
    ));
    await telegramSend(env, chatId, `☰ ${Ltxt(linkLang, 'Menyu pastda ochildi', '메뉴가 아래에 열렸습니다')}`, tgReplyKeyboard(linkLang));
    return 'ok';
  }
  user = await upsertUserBy(env, 'telegram', tgId, name);
  await env.DB.prepare('UPDATE users SET telegram_chat_id = ?1 WHERE id = ?2').bind(chatId, user.id).run();
  const token = await openLoginSession(env, user.id);
  await env.DB.prepare("UPDATE telegram_login_codes SET status = 'done', user_id = ?2, session_token = ?3 WHERE code = ?1 AND status = 'pending'")
    .bind(code, user.id, token).run();
  // Link the user's latest operational session so push messages can reach this chat.
  const ops = await latestOpsSessionForUser(env, user.id);
  if (ops) await env.DB.prepare('UPDATE sessions SET telegram_chat_id = COALESCE(telegram_chat_id, ?1) WHERE id = ?2').bind(chatId, ops.id).run();
  const loginLang = tgLang(ops?.lang, message.from?.language_code);
  // No ?tg_login= URL button: it would open Telegram's in-app WebView and log in there instead of the browser the person came from.
  await telegramSend(env, chatId, Ltxt(loginLang,
    '✅ <b>NightOps</b> — kirish tasdiqlandi.\n\n↩️ <b>Ilovaga qayting</b> (Safari yoki ochiq brauzer) — kirish avtomatik tasdiqlanadi. Telegram ichidagi brauzerda ochmang.\n\nEndi shu bot orqali:\n/next — keyingi mashina\n/done — mashinani bajarildi qilish\n/cars 4483 — mashina xotirasi',
    '✅ <b>NightOps</b> — 로그인이 확인되었습니다.\n\n↩️ <b>앱(Safari)으로 돌아가세요</b> — 로그인이 자동으로 완료됩니다. Telegram 내 브라우저에서는 열지 마세요.\n\n이제 이 봇에서:\n/next — 다음 차량\n/done — 완료 처리\n/cars 4483 — 차량 메모',
  ));
  await telegramSend(env, chatId, `☰ ${Ltxt(loginLang, 'Menyu pastda ochildi', '메뉴가 아래에 열렸습니다')}`, tgReplyKeyboard(loginLang));
  return 'ok';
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

function jobTelegramText(env: Env, job: Job, jobs: Job[], vehicle?: any, lang: TgLang = 'uz'): string {
  void env;
  const remaining = jobs.filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find').length;
  const tags = job.tags.map((t) => `${TAG_DEFS[t]?.ko || t} · ${TAG_DEFS[t]?.uz || ''}`).join('\n');
  const lines = [
    `🎯 <b>${escHtml(job.floor_code)} · ${escHtml(job.pillar_code)}</b>  —  <b>${escHtml(job.plate || '—')}</b>`,
    vehicle ? `🚗 ${escHtml([vehicle.model, vehicle.color].filter(Boolean).join(' · '))}` : (job.model_text ? `🚗 ${escHtml(job.model_text)}` : ''),
    job.note_original ? `📝 ${escHtml(job.note_original)}` : '',
    tags ? `⚠️ ${escHtml(tags)}` : '',
    `📊 ${jobs.filter((j) => j.status === 'done').length} / ${jobs.length} ${Ltxt(lang, 'bajarildi', '완료')} · ${remaining} ${Ltxt(lang, 'ta qoldi', '대 남음')}`,
  ].filter(Boolean);
  return lines.join('\n');
}

/** Next car card with inline Done / Skip / Problem buttons + refresh/route/stats shortcuts. */
async function sendTodayToChat(env: Env, chatId: string, langOpt?: TgLang): Promise<void> {
  const ctx = await workerContextForChat(env, chatId);
  const lang: TgLang = langOpt || tgLang(ctx?.sess?.lang);
  if (!ctx || !ctx.shift) {
    await telegramSend(env, chatId, Ltxt(lang, "Bugun hali topshiriq yo'q. Menejer topshiriq yuborishini kuting.", '아직 오늘 배차가 없습니다. 관리자 배차를 기다려 주세요.'), tgReplyKeyboard(lang));
    return;
  }
  const next = nextJobOf(ctx.jobs);
  if (!next) {
    await telegramSend(env, chatId, `🎉 ${Ltxt(lang, 'Barcha mashinalar bajarildi', '모든 차량 완료')} (${ctx.jobs.length}/${ctx.jobs.length}).`, tgReplyKeyboard(lang));
    return;
  }
  const key = next.plate_key || (next.plate || '').replace(/[^0-9]/g, '');
  const v = key ? await env.DB.prepare('SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? AND plate_key = ?').bind(ctx.sess.company_id, ctx.sess.building_slug, key).first() : null;
  const text = jobTelegramText(env, next, ctx.jobs, v, lang);
  const kb: Keyboard = {
    inline_keyboard: [
      [{ text: `✅ ${Ltxt(lang, 'Bajarildi', '완료')}`, callback_data: `done:${next.id}` }, { text: `⏭ ${Ltxt(lang, 'Oʻtkazish', '건너뛰기')}`, callback_data: `skip:${next.id}` }],
      [{ text: `⚠️ ${Ltxt(lang, 'Muammo', '문제')}`, callback_data: `problem:${next.id}` }, { text: `🔄 ${Ltxt(lang, 'Yangilash', '새로고침')}`, callback_data: 'today' }],
      [{ text: `🗺 ${Ltxt(lang, 'Marshrut', '동선')}`, callback_data: 'route' }, { text: `📊 ${Ltxt(lang, 'Hisob', '현황')}`, callback_data: 'stats' }],
    ],
  };
  await telegramSend(env, chatId, text, kb);
}

/** Mark a job skipped or issue from Telegram (tenant-scoped; issue also drops a manager-visible message). */
async function markJobSimpleStatus(env: Env, jobId: string, sess: { company_id: string; building_slug: string; id?: string; name?: string }, status: 'skipped' | 'issue'): Promise<Job | null> {
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(jobId, sess.company_id, sess.building_slug).first();
  if (!job) return null;
  if (job.status === 'done') return rowToJob(job);
  const now = nowMs();
  const extraSql = status === 'issue' ? "issue_note = 'telegram'" : "skip_reason = 'telegram'";
  await env.DB.prepare(`UPDATE jobs SET status = ?, ${extraSql}, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?`)
    .bind(status, now, jobId, sess.company_id, sess.building_slug).run();
  if (status === 'issue') {
    try {
      await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid('ms'), job.shift_id, job.company_id, job.building_slug, jobId, 'worker', sess.name || 'Ishchi',
          `[${job.floor_code} ${job.pillar_code} ${job.plate || ''}] Muammo (Telegram)`.trim(), 'uz', '{}', 'issue', now, sess.id || null).run();
    } catch { /* non-fatal */ }
  }
  return rowToJob({ ...job, status, updated_at: now });
}

/** /route — live floor-by-floor summary (B5 → B1). */
async function sendRouteToChat(env: Env, chatId: string, langOpt?: TgLang): Promise<void> {
  const ctx = await workerContextForChat(env, chatId);
  const lang: TgLang = langOpt || tgLang(ctx?.sess?.lang);
  if (!ctx || !ctx.shift || ctx.jobs.length === 0) {
    await telegramSend(env, chatId, Ltxt(lang, "Bugun hali topshiriq yo'q. Menejer topshiriq yuborishini kuting.", '아직 오늘 배차가 없습니다. 관리자 배차를 기다려 주세요.'), tgReplyKeyboard(lang));
    return;
  }
  const buildingName = ctx.building?.name_ko || ctx.building?.name || null;
  await telegramSend(env, chatId, tgRouteText(ctx.jobs, lang, buildingName), tgReplyKeyboard(lang));
}

/** /stats — today's totals + avg min/car + estimated finish. */
async function sendStatsToChat(env: Env, chatId: string, langOpt?: TgLang): Promise<void> {
  const ctx = await workerContextForChat(env, chatId);
  const lang: TgLang = langOpt || tgLang(ctx?.sess?.lang);
  if (!ctx || !ctx.shift) {
    await telegramSend(env, chatId, Ltxt(lang, "Bugun hali topshiriq yo'q.", '아직 오늘 배차가 없습니다.'), tgReplyKeyboard(lang));
    return;
  }
  await telegramSend(env, chatId, tgStatsText(ctx.jobs, lang, ctx.shift.date), tgReplyKeyboard(lang));
}

/** /cars → plate lookup when 4 digits are given, otherwise the recent car-memory list. */
async function handleCarsIntent(env: Env, chatId: string, text: string, lang: TgLang): Promise<void> {
  const digits = text.replace(/^\/cars/i, '').replace(/[^0-9]/g, '');
  if (digits.length >= 4) { await handleCarsCommand(env, chatId, digits.slice(-4)); return; }
  const ctx = await workerContextForChat(env, chatId);
  if (!ctx) { await telegramSend(env, chatId, 'Avval ilovada Telegramni ulang yoki /start buyrug\'ini bosing.'); return; }
  const r = await env.DB.prepare('SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? ORDER BY COALESCE(last_washed_at, updated_at, created_at) DESC LIMIT 5')
    .bind(ctx.sess.company_id, ctx.sess.building_slug).all();
  await telegramSend(env, chatId, tgVehicleListText((r.results || []) as any[], lang), tgReplyKeyboard(lang));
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
  // Optional: once the webhook is registered with a secret_token, only Telegram can call this route.
  if (env.TELEGRAM_WEBHOOK_SECRET) {
    const given = request.headers.get('x-telegram-bot-api-secret-token') || '';
    if (!given || !safeEqual(given, env.TELEGRAM_WEBHOOK_SECRET)) return err('forbidden', 403, 'bad_webhook_secret');
  }
  await syncTelegramCommands(env); // setMyCommands: /start /menu /next /route /stats /cars /done /help (once per isolate)
  let update: any = {};
  try { update = await request.json(); } catch { return json({ ok: true }); }

  if (update.callback_query) {
    const cb = update.callback_query;
    const chatId = String(cb.message?.chat?.id ?? cb.from?.id ?? '');
    const data = String(cb.data || '');
    const ack = data.startsWith('done:') ? '✅' : data.startsWith('skip:') ? '⏭' : data.startsWith('problem:') ? '⚠️' : '';
    await telegramApi(env, 'answerCallbackQuery', { callback_query_id: cb.id, text: ack });
    if (!chatId) return json({ ok: true });
    const ctx = await workerContextForChat(env, chatId);
    const lang = tgLang(ctx?.sess?.lang, cb.from?.language_code);
    if (data.startsWith('done:')) {
      const job = ctx ? await markJobDone(env, data.slice(5), ctx.sess) : null;
      if (job) await telegramSend(env, chatId, `✅ <b>${escHtml(job.floor_code)} · ${escHtml(job.pillar_code)} ${escHtml(job.plate || '')}</b> — ${Ltxt(lang, 'bajarildi', '완료')}.`, tgReplyKeyboard(lang));
      await sendTodayToChat(env, chatId, lang);
    } else if (data.startsWith('skip:')) {
      const job = ctx ? await markJobSimpleStatus(env, data.slice(5), ctx.sess, 'skipped') : null;
      if (job) await telegramSend(env, chatId, `⏭ <b>${escHtml(job.floor_code)} · ${escHtml(job.pillar_code)} ${escHtml(job.plate || '')}</b> — ${Ltxt(lang, 'oʻtkazib yuborildi', '건너뛰었습니다')}.`, tgReplyKeyboard(lang));
      await sendTodayToChat(env, chatId, lang);
    } else if (data.startsWith('problem:')) {
      const job = ctx ? await markJobSimpleStatus(env, data.slice(8), ctx.sess, 'issue') : null;
      if (job) await telegramSend(env, chatId, `⚠️ <b>${escHtml(job.floor_code)} · ${escHtml(job.pillar_code)} ${escHtml(job.plate || '')}</b> — ${Ltxt(lang, 'muammo qayd etildi. Menejerga xabar yuborildi', '문제가 기록되었습니다. 관리자에게 알림이 전송되었습니다')}.`, tgReplyKeyboard(lang));
      await sendTodayToChat(env, chatId, lang);
    } else if (data === 'today') {
      await sendTodayToChat(env, chatId, lang);
    } else if (data === 'route') {
      await sendRouteToChat(env, chatId, lang);
    } else if (data === 'stats') {
      await sendStatsToChat(env, chatId, lang);
    }
    return json({ ok: true });
  }

  const message = update.message;
  if (!message?.chat?.id) return json({ ok: true });
  const chatId = String(message.chat.id);
  const text = String(message.text || '').trim();
  const fromName = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ') || message.from?.username || '';

  /* /start with login_ / link_ payloads (1-tap sign-in & account linking); plain /start falls through to the menu */
  if (text.startsWith('/start')) {
    const payload = text.split(/\s+/)[1] || '';
    if (payload.startsWith('login_')) {
      const res = await completeTelegramLogin(env, payload, message);
      if (res === 'conflict') {
        await telegramSend(env, chatId, "⚠️ Bu Telegram akkaunt boshqa NightOps hisobiga allaqachon ulangan. Avval o'sha hisobdan chiqing yoki boshqa Telegram akkauntdan foydalaning.");
      } else if (res === 'expired') {
        await telegramSend(env, chatId, "⚠️ Kod muddati tugagan. Ilovada «Telegramni ulash» yoki «Telegram bilan kirish» tugmasini qayta bosing.");
      } else if (res !== 'ok') {
        await telegramSend(env, chatId, "⚠️ Kirish kodi eskirgan yoki ishlatilgan. Ilovada «Telegramni ulash» yoki «Telegram bilan kirish» tugmasini qayta bosing.");
      }
      return json({ ok: true });
    }
    if (payload.startsWith('link_')) {
      const token = payload.slice(5);
      const sess = await env.DB.prepare('SELECT * FROM sessions WHERE telegram_link_token = ? LIMIT 1').bind(token).first();
      if (sess) {
        await env.DB.prepare('UPDATE sessions SET telegram_chat_id = ? WHERE id = ?').bind(chatId, sess.id).run();
        if (sess.user_id) await env.DB.prepare('UPDATE users SET telegram_chat_id = ? WHERE id = ?').bind(chatId, sess.user_id).run();
        const linkLang = tgLang(sess.lang, message.from?.language_code);
        await telegramSend(env, chatId, `✅ <b>NightOps</b> — ${Ltxt(linkLang, 'ulandi!', '연결되었습니다!')}`, {
          inline_keyboard: [[{ text: '🎯 Bugungi ish', callback_data: 'today' }]],
        });
        await telegramSend(env, chatId, `☰ ${Ltxt(linkLang, 'Menyu pastda ochildi', '메뉴가 아래에 열렸습니다')}`, tgReplyKeyboard(linkLang));
      } else {
        await telegramSend(env, chatId, "⚠️ Ulanish havolasi eskirgan. Ilovadagi «Telegramni ulash» tugmasini qayta bosing.");
      }
      return json({ ok: true });
    }
  }

  /* ReplyKeyboard buttons + slash commands → live D1 actions (no Telegram Mini App WebView). */
  const intent = tgIntent(text);
  if (intent) {
    const ctx = await workerContextForChat(env, chatId);
    const lang = tgLang(ctx?.sess?.lang, message.from?.language_code);
    if (intent === 'menu') {
      await telegramSend(env, chatId, `🌙 <b>NightOps</b>${fromName ? ` — ${escHtml(fromName)}` : ''}\n${Ltxt(lang, 'Menyu pastdagi tugmalarda. Kerakli tugmani tanlang:', '메뉴는 아래 버튼에 있습니다. 원하는 버튼을 누르세요:')}`, tgReplyKeyboard(lang));
      if (ctx?.shift) await sendTodayToChat(env, chatId, lang);
      return json({ ok: true });
    }
    if (intent === 'help') { await telegramSend(env, chatId, tgHelpText(lang), tgReplyKeyboard(lang)); return json({ ok: true }); }
    if (intent === 'next') { await sendTodayToChat(env, chatId, lang); return json({ ok: true }); }
    if (intent === 'route') { await sendRouteToChat(env, chatId, lang); return json({ ok: true }); }
    if (intent === 'stats') { await sendStatsToChat(env, chatId, lang); return json({ ok: true }); }
    if (intent === 'cars') { await handleCarsIntent(env, chatId, text, lang); return json({ ok: true }); }
    if (intent === 'app') {
      const appUrl = (env.APP_BASE_URL || NIGHTSOPS_APP_URL).replace(/\/$/, '');
      // v3.0.13: a linked Telegram user gets a 5-minute one-time handoff URL so the button opens
      // their real logged-in NightOps account inside Telegram's in-app browser (no Safari cookie needed).
      let userRow: any = null;
      if (ctx?.sess?.user_id) userRow = await env.DB.prepare('SELECT id FROM users WHERE id = ?1').bind(ctx.sess.user_id).first().catch(() => null);
      if (!userRow) userRow = await env.DB.prepare('SELECT id FROM users WHERE telegram_chat_id = ?1 ORDER BY created_at DESC LIMIT 1').bind(chatId).first().catch(() => null);
      if (userRow?.id) {
        let openUrl = appUrl;
        try { openUrl = await mintTgOpenUrl(env, appUrl, String(userRow.id)); } catch { openUrl = appUrl; }
        await telegramSend(env, chatId, Ltxt(lang,
          '🌐 <b>NightOps</b> — ilovani ochish uchun bosing. Hisobingizga avtomatik kirasiz.',
          '🌐 <b>NightOps</b> — 앱을 열려면 누르세요. 계정으로 자동 로그인됩니다.'), { inline_keyboard: [[{ text: '🌐 NightOps', url: openUrl }]] });
      } else {
        await telegramSend(env, chatId, `🌐 <b>NightOps</b> — ${escHtml(appUrl)}`, tgReplyKeyboard(lang));
        await telegramSend(env, chatId, Ltxt(lang,
          "Ilovani ochish uchun bosing — lekin <b>Safari yoki ochiq brauzerda</b> oching. Telegram ichidagi brauzerda hisob saqlanmaydi.",
          "앱을 열려면 누르세요 — 단, <b>Safari 등 열린 브라우저</b>에서 여세요. Telegram 내 브라우저에서는 로그인이 유지되지 않습니다."), { inline_keyboard: [[{ text: '🌐 NightOps', url: appUrl }]] });
      }
      return json({ ok: true });
    }
    if (intent === 'done') {
      if (!ctx || !ctx.shift) { await telegramSend(env, chatId, Ltxt(lang, "Bugun hali topshiriq yo'q.", '아직 오늘 배차가 없습니다.'), tgReplyKeyboard(lang)); return json({ ok: true }); }
      const next = nextJobOf(ctx.jobs);
      if (!next) { await telegramSend(env, chatId, Ltxt(lang, 'Barcha mashinalar allaqachon bajarilgan ✅', '모든 차량이 이미 완료되었습니다 ✅'), tgReplyKeyboard(lang)); return json({ ok: true }); }
      const job = await markJobDone(env, next.id, ctx.sess);
      if (job) await telegramSend(env, chatId, `✅ <b>${escHtml(job.floor_code)} · ${escHtml(job.pillar_code)} ${escHtml(job.plate || '')}</b> — ${Ltxt(lang, 'bajarildi', '완료')}.`, tgReplyKeyboard(lang));
      await sendTodayToChat(env, chatId, lang);
      return json({ ok: true });
    }
  }

  if (text && !text.startsWith('/')) {
    const ctx = await workerContextForChat(env, chatId);
    const lang = tgLang(ctx?.sess?.lang, message.from?.language_code);
    if (ctx && ctx.sess) {
      await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, read_by_worker, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(uid('ms'), ctx.shift?.id ?? null, ctx.sess.company_id, ctx.sess.building_slug, null, 'worker', ctx.sess.name || fromName || 'Ishchi',
          text.slice(0, 500), hasHangul(text) ? 'ko' : 'uz', '{}', 'chat', nowMs(), null, 0, ctx.sess.id).run();
      // Push to any manager chat linked? Managers read it in Live tab.
      await telegramSend(env, chatId, Ltxt(lang, '📨 Xabaringiz menejerga yuborildi.', '📨 메시지가 관리자에게 전송되었습니다.'), tgReplyKeyboard(lang));
    } else {
      await telegramSend(env, chatId, "Avval ilovada Telegramni ulang yoki /start buyrug'ini bosing.", tgReplyKeyboard(lang));
    }
    return json({ ok: true });
  }

  await telegramSend(env, chatId, 'Buyruqlar: /start /menu /next /route /stats /cars 4483 /done /help', tgReplyKeyboard('uz'));
  return json({ ok: true });
}

async function pushTelegramToSessions(env: Env, sessionIds: string[], text: string, jobId?: string | null): Promise<number> {
  if (!env.TELEGRAM_BOT_TOKEN || sessionIds.length === 0) return 0;
  let sent = 0;
  // Batched IN(...) lookup instead of one SELECT per recipient (N+1 audit).
  const byId = new Map<string, any>();
  for (const ids of chunkArr(sessionIds, 80)) {
    const rows = await env.DB.prepare(`SELECT id, telegram_chat_id, notify_telegram, user_id FROM sessions WHERE id IN (${inPlaceholders(ids.length)})`)
      .bind(...ids).all();
    for (const row of rows.results || []) byId.set(row.id, row);
  }
  for (const sid of sessionIds) {
    const s = byId.get(sid);
    if (!s?.telegram_chat_id || Number(s.notify_telegram ?? 1) === 0) continue;
    const base = (env.APP_BASE_URL || CANONICAL_ORIGIN).replace(/\/$/, '');
    let openUrl = base;
    if (s.user_id) { try { openUrl = await mintTgOpenUrl(env, base, String(s.user_id)); } catch { openUrl = base; } }
    const kb: Keyboard = {
      inline_keyboard: [
        jobId ? [{ text: '✅ Bajarildi', callback_data: `done:${jobId}` }, { text: '🎯 Bugungi ish', callback_data: 'today' }] : [{ text: '🎯 Bugungi ish', callback_data: 'today' }],
        [{ text: '🚀 NightOps ilovasi', url: openUrl }],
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
  if (demo) {
    // A demo tap seeds a whole workspace (history, jobs, attendance) — cap it tighter than signup.
    if (!(await rateLimitD1(env, `demo:${clientIp(request)}`, 8, 60_000))) return rateLimitedResp();
    return handleDemoOnboard(env, role, name, lang);
  }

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
    .bind(coId, 'NightOps Demo Crew', 'NightOps 데모팀', 'demo', 0, 'pilot', JSON.stringify({ payroll: { monthly_rate: 3000000, daily_rate: 120000 } }), nowMs()).run();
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
  await env.DB.batch(demoVehicles.map((v) => env.DB.prepare(
    `INSERT OR IGNORE INTO vehicles (id, company_id, building_slug, plate_key, plate_display, model, color, notes, scratch_notes_json, last_floor_code, last_pillar_code, last_washed_at, seen_count, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(uid('vh'), coId, building.slug, v.key, v.display, v.model, v.color, v.notes, JSON.stringify(v.scratch), v.floor, v.pillar, now - 3 * 86400000, 4, now, now)));

  // Demo: one manager message + one new-car drop already sitting in the inbox
  const seedMsg = async (kind: string, ko: string, uz: string, jobId: string | null) => {
    await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, read_by_worker, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('ms'), shiftId, coId, building.slug, jobId, 'manager', '팀장님', ko, 'ko', JSON.stringify({ ko, uz }), kind, now - 60_000, sessId, 0, sessId).run();
  };
  await seedMsg('drop', '5층 D12 9090 기스주의 — 천천히 작업해 주세요', "5-qavat D12 9090 — tirnalish xavfi, sekin ishlang", null);

  // Month-to-date + last month of completed shifts, attendance & payroll so Daily / Weekly / Monthly reports differ.
  await seedDemoHistory(env, coId, building, sess);

  const demoState = await buildState(env, sess);
  return json(demoState);
}

/* ── demo history: deterministic multi-week shifts + attendance ───────────── */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

const DEMO_HISTORY_MODELS = ['BMW 5', 'Grandeur', 'Kia K5', 'Sonata', 'GV80', 'Model Y', 'Kia Ray', 'Carnival', 'Santa Fe', 'Tucson'];
const DEMO_HISTORY_TAGS = ['wax', 'interior', 'glass', 'bottom', 'wheels'];
const DEMO_HISTORY_PILLARS = ['A01', 'A04', 'A07', 'B12', 'B19', 'C03', 'C08', 'D12', 'D16', 'E05'];

async function seedDemoHistory(env: Env, companyId: string, building: BuildingMap, worker: any): Promise<void> {
  const today = todayKST();
  const [ty, tm] = today.split('-').map(Number);
  const from = new Date(Date.UTC(ty, tm - 2, 1)).toISOString().slice(0, 10); // 1st of previous month
  const yesterday = kstDateMinus(1, today);
  const floorOrder: string[] = building.floor_order?.length ? building.floor_order : building.floors.map((f) => f.code);
  const workerId = worker?.id || null;
  const workerName = worker?.name || 'Crew';
  const coTag = String(companyId).replace(/[^a-zA-Z0-9]/g, '').slice(-10);
  const stmts: any[] = [];

  const now = nowMs();
  // Today: attendance already marked present so the daily report's attendance is not blank.
  if (workerId) {
    stmts.push(env.DB.prepare(
      `INSERT OR IGNORE INTO worker_attendance (id, company_id, building_slug, session_id, worker_name, date, status, note, recorded_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(`wa_demo_${coTag}_${today.replace(/-/g, '')}_${String(workerId).slice(-8)}`, companyId, building.slug, workerId, workerName, today, 'present', null, workerId, now, now));
  }

  let d = from;
  while (d <= yesterday) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay(); // 0 = Sunday
    const off = dow === 0 || !!nightOffFor(d);
    if (!off) {
      const h = fnv1a('np-demo-' + d);
      let cars = 35 + (h % 7); // 35..41 cars per night
      if (dow === 6) cars -= 9; // Saturday lighter
      if (dow === 5) cars -= 2; // Friday lighter
      const ymd = d.replace(/-/g, '');
      const shiftId = `sh_demo_${coTag}_${ymd}`;
      const startMs = Date.parse(`${d}T12:00:00Z`); // 12:00 UTC = 21:00 KST
      const endMs = startMs + 6 * 3600_000;
      stmts.push(env.DB.prepare(
        `INSERT INTO shifts (id, company_id, building_slug, date, starts_at, ends_at, status, raw_dispatch_text, floor_order_json, shift_message, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(shiftId, companyId, building.slug, d, startMs, endMs, 'closed', '', JSON.stringify(floorOrder), '', startMs, endMs));

      for (let i = 0; i < cars; i++) {
        const jh = fnv1a(`np-demo-job-${d}-${i}`);
        const r = jh % 100;
        const status = r < 94 ? 'done' : r < 97 ? 'issue' : r < 99 ? 'skipped' : 'cant_find';
        const dur = 480 + (jh % 540); // 8..17 minutes per car
        const floor = floorOrder[(jh >>> 4) % floorOrder.length] || floorOrder[0] || 'B5';
        const pillar = DEMO_HISTORY_PILLARS[(jh >>> 3) % DEMO_HISTORY_PILLARS.length];
        const plate = String(1000 + ((jh >>> 8) % 9000));
        const model = DEMO_HISTORY_MODELS[(jh >>> 5) % DEMO_HISTORY_MODELS.length];
        const tag = DEMO_HISTORY_TAGS[(jh >>> 12) % DEMO_HISTORY_TAGS.length];
        const started = startMs + i * 11 * 60_000 + (jh % 120) * 1000;
        const timed = status === 'done' || status === 'issue';
        const doneAt = timed ? started + dur * 1000 : null;
        stmts.push(env.DB.prepare(
          `INSERT INTO jobs (id, shift_id, company_id, building_slug, floor_code, pillar_code, plate, plate_key, model_text, tags_json, note_original, note_translated_json,
             assigned_worker_id, assigned_name, route_order, status, source, needs_review, confidence, started_at, done_at, duration_sec, client_uuid, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        ).bind(
          `jb_demo_${coTag}_${ymd}_${String(i).padStart(2, '0')}`, shiftId, companyId, building.slug, floor, pillar, plate, plate, model,
          JSON.stringify([tag]), null, '{}', workerId, workerName, i + 1, status, 'dispatch_parse', 0, 0.9,
          status === 'skipped' || status === 'cant_find' ? null : started, doneAt, timed ? dur : null, null, started, doneAt || started,
        ));
      }

      if (workerId) {
        const ah = fnv1a('np-demo-att-' + d + String(workerId));
        const ar = ah % 100;
        const ast = ar < 92 ? 'present' : ar < 96 ? 'sick' : 'absent';
        stmts.push(env.DB.prepare(
          `INSERT OR IGNORE INTO worker_attendance (id, company_id, building_slug, session_id, worker_name, date, status, note, recorded_by, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        ).bind(`wa_demo_${coTag}_${ymd}_${String(workerId).slice(-8)}`, companyId, building.slug, workerId, workerName, d, ast, null, workerId, startMs, startMs));
      }
    }
    d = kstDateMinus(-1, d);
  }

  for (const part of chunkArr(stmts, 80)) await env.DB.batch(part);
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
  if (jobs.length) await env.DB.batch(jobs.map((j) => upsertJobStmt(env, j)));
  return jobs;
}

/** Prepared statement for one job upsert — callers batch many rows with env.DB.batch([...]). */
function upsertJobStmt(env: Env, j: Job): any {
  // PIPA: plates are stored as last-4 only, and raw lines never keep a full plate.
  const plate = j.plate != null && j.plate !== '' ? plateLast4(String(j.plate)) : null;
  const plateKey = j.plate_key != null && j.plate_key !== '' ? plateLast4(String(j.plate_key)) : null;
  const rawLine = j.raw_line ? redactPlates(j.raw_line) : null;
  return env.DB.prepare(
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
  );
}

async function upsertJobFull(env: Env, j: Job): Promise<void> {
  await upsertJobStmt(env, j).run();
}

async function handleManagerInvite(env: Env, sess: any): Promise<Response> {
  if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
  let row = await env.DB.prepare("SELECT code FROM invite_codes WHERE company_id = ? AND building_slug = ? AND role = 'manager' AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1")
    .bind(sess.company_id, sess.building_slug).first();
  let code = row?.code as string | undefined;
  if (!code) code = await generateInviteCode(env, sess.company_id, sess.building_slug, 'manager', 'MGR');
  const base = (env.APP_BASE_URL || CANONICAL_ORIGIN).replace(/\/$/, '');
  const co = await env.DB.prepare('SELECT referral_bonus_slots FROM companies WHERE id = ?').bind(sess.company_id).first();
  return json({ ok: true, code, link: `${base}/?invite=${encodeURIComponent(code)}`, bonus_slots: Number(co?.referral_bonus_slots || 0), max_workers: 5 + Number(co?.referral_bonus_slots || 0) });
}

async function handleJoin(env: Env, request: Request): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const code = String(body.code || '').trim().toUpperCase();
  const name = String(body.name || 'Crew').trim().slice(0, 40) || 'Crew';
  const lang: Lang = body.lang === 'ko' ? 'ko' : 'uz';
  if (!code) return err('code required', 400, 'invalid_code');
  const inv = await env.DB.prepare('SELECT * FROM invite_codes WHERE code = ? AND revoked_at IS NULL').bind(code).first();
  if (!inv) return err('Invite code not found', 404, 'invalid_code');
  // v3.0.13: demo workspaces are sandbox-only — a real account can never join one and inherit seeded demo cars.
  const coRow = await env.DB.prepare('SELECT referral_bonus_slots, preset_key FROM companies WHERE id = ?').bind(inv.company_id).first();
  if (!coRow || coRow.preset_key === 'demo' || String(inv.company_id).startsWith('co_demo_')) return err('Invite code not found', 404, 'invalid_code');
  // v3: 5 free worker slots per team + referral bonus slots (up to +3).
  const maxWorkers = 5 + Number(coRow?.referral_bonus_slots || 0);
  const wcRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM sessions WHERE company_id = ? AND building_slug = ? AND role = 'worker' AND demo = 0")
    .bind(inv.company_id, inv.building_slug).first();
  if ((inv.role || 'worker') === 'worker' && Number(wcRow?.c || 0) >= maxWorkers) {
    return json({ error: `Worker slot limit reached (${maxWorkers}). Share the NightOps referral link for +3 bonus slots.`, code: 'slot_limit', max_workers: maxWorkers, bonus_slots: maxWorkers - 5 }, 403);
  }
  // v3 affiliate: inviting a Manager from another building unlocks +3 worker slots for the inviter's team.
  let bonusGranted = false;
  if (inv.role === 'manager') {
    const mgrCount = await env.DB.prepare("SELECT COUNT(*) AS c FROM sessions WHERE company_id = ? AND building_slug = ? AND role = 'manager' AND demo = 0")
      .bind(inv.company_id, inv.building_slug).first();
    if (Number(mgrCount?.c || 0) >= 1 && Number(coRow?.referral_bonus_slots || 0) < 3) {
      await env.DB.prepare('UPDATE companies SET referral_bonus_slots = 3 WHERE id = ?').bind(inv.company_id).run();
      bonusGranted = true;
    }
  }
  const sessId = uid('se');
  const token = uid('tk') + uid('');
  await env.DB.prepare('INSERT INTO sessions (id, token, company_id, building_slug, role, name, lang, demo, last_seen_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(sessId, token, inv.company_id, inv.building_slug, inv.role || 'worker', name, lang, 0, nowMs(), nowMs()).run();
  const sess = await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(sessId).first();
  return json(await buildState(env, sess));
}

// ── sync ──────────────────────────────────────────────────────────────────────
// Editing a car (v3.0.14): floor, pillar/bay, plate last-4, model, tags, note + status — sanitized below.
const JOB_PATCH_FIELDS = new Set([
  'status', 'started_at', 'done_at', 'duration_sec', 'skip_reason', 'issue_note', 'manager_reply',
  'route_order', 'route_section', 'walk_seconds_est', 'photo_count', 'assigned_worker_id', 'assigned_name',
  'floor_code', 'pillar_code', 'plate', 'plate_key', 'model_text', 'tags', 'note_original', 'needs_review', 'confidence',
]);
const EDITABLE_JOB_STATUSES = new Set(['queued', 'in_progress', 'done', 'skipped', 'issue', 'cant_find']);

async function handleSync(env: Env, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const ops: any[] = Array.isArray(body.ops) ? body.ops.filter((op: any) => op?.client_uuid && op?.entity) : [];
  let processed = 0;
  // N+1 audit: one batched op_log lookup for the whole sync batch (was one SELECT per op).
  const seenIds = new Set<string>();
  for (const part of chunkArr([...new Set(ops.map((op: any) => String(op.client_uuid)))], 80)) {
    const r = await env.DB.prepare(`SELECT client_uuid FROM op_log WHERE client_uuid IN (${inPlaceholders(part.length)})`).bind(...part).all();
    for (const row of r.results || []) seenIds.add(row.client_uuid);
  }
  const logStmts: any[] = [];
  const logSql = 'INSERT OR IGNORE INTO op_log (client_uuid, session_id, entity, received_at, status) VALUES (?,?,?,?,?)';
  for (const op of ops) {
    if (seenIds.has(op.client_uuid)) { processed++; continue; }
    seenIds.add(op.client_uuid); // guard duplicate client_uuid inside the same batch
    try {
      switch (op.entity) {
        case 'job_event': await applyJobEvent(env, sess, op.payload || {}); break;
        case 'job_delete': await applyJobDelete(env, sess, op.payload || {}); break;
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
      logStmts.push(env.DB.prepare(logSql).bind(op.client_uuid, sess.id, op.entity, nowMs(), 'error'));
      continue;
    }
    logStmts.push(env.DB.prepare(logSql).bind(op.client_uuid, sess.id, op.entity, nowMs(), 'ok'));
    processed++;
  }
  if (logStmts.length) await env.DB.batch(logStmts);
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
  for (const [k, raw] of Object.entries(patch)) {
    if (!JOB_PATCH_FIELDS.has(k) || k === 'updated_at') continue;
    let v: any = raw;
    if (k === 'floor_code') {
      const f = String(v || '').toUpperCase().trim();
      if (!/^B[1-7]$/.test(f)) continue;
      v = f;
    } else if (k === 'pillar_code') {
      const pm = String(v || '').toUpperCase().replace(/\s+/g, '').match(/^([A-F])-?(\d{1,2})$/);
      if (!pm) continue;
      v = `${pm[1]}${String(Number(pm[2])).padStart(2, '0')}`;
    } else if (k === 'plate' || k === 'plate_key') {
      v = v != null && String(v).trim() !== '' ? plateLast4(String(v)) : null;
    } else if (k === 'tags') {
      const arr = Array.isArray(v) ? v : [];
      const clean = arr.map((x: any) => String(x)).filter((x: string) => Object.prototype.hasOwnProperty.call(TAG_DEFS, x));
      sets.push('tags_json = ?');
      vals.push(JSON.stringify(Array.from(new Set(clean))));
      continue;
    } else if (k === 'model_text' || k === 'note_original') {
      v = v != null && String(v).trim() !== '' ? String(v).slice(0, 200) : null;
    } else if (k === 'status') {
      const st = String(v || '');
      if (!EDITABLE_JOB_STATUSES.has(st)) continue;
    } else if (k === 'needs_review') {
      v = v ? 1 : 0;
    }
    sets.push(`${k} = ?`);
    vals.push(v === undefined ? null : v);
  }
  // Keep plate / plate_key in step: a client may send only one of them.
  if (Object.prototype.hasOwnProperty.call(patch, 'plate') && !Object.prototype.hasOwnProperty.call(patch, 'plate_key')) {
    sets.push('plate_key = ?');
    vals.push(patch.plate != null && String(patch.plate).trim() !== '' ? plateLast4(String(patch.plate)) : null);
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'plate_key') && !Object.prototype.hasOwnProperty.call(patch, 'plate')) {
    sets.push('plate = ?');
    vals.push(patch.plate_key != null && String(patch.plate_key).trim() !== '' ? plateLast4(String(patch.plate_key)) : null);
  }
  if (patch.status === 'done') {
    const doneAt = Number(patch.done_at) || nowMs();
    const started = Number(patch.started_at) || Number(job.started_at) || doneAt - 600_000;
    if (!('done_at' in patch)) { sets.push('done_at = ?'); vals.push(doneAt); }
    if (!('started_at' in patch)) { sets.push('started_at = ?'); vals.push(started); }
    if (!('duration_sec' in patch)) { sets.push('duration_sec = ?'); vals.push(Math.max(1, Math.round((doneAt - started) / 1000))); }
  } else if (patch.status === 'queued') {
    if (!('done_at' in patch)) { sets.push('done_at = ?'); vals.push(null); }
    if (!('duration_sec' in patch)) { sets.push('duration_sec = ?'); vals.push(null); }
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    vals.push(nowMs());
    await env.DB.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ? AND company_id = ? AND building_slug = ?`)
      .bind(...vals, jobId, sess.company_id, sess.building_slug).run();
  }
  if (patch.status === 'done') await enrichVehicle(env, job, Number(patch.done_at) || nowMs());
  const msg = payload.message;
  if (msg?.original_text) {
    await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('ms'), job.shift_id, sess.company_id, job.building_slug, jobId, sess.role, sess.name,
        String(msg.original_text).slice(0, 500), msg.original_lang || 'ko', '{}', msg.kind || 'chat', nowMs(), sess.id).run();
  }
}

/** Remove a car from the shift (tenant + per-worker isolation enforced like applyJobEvent). */
async function applyJobDelete(env: Env, sess: any, payload: any) {
  const jobId = payload?.job_id;
  if (!jobId) return;
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(jobId, sess.company_id, sess.building_slug).first();
  if (!job) return;
  if (sess.role !== 'manager' && !sess.demo && job.assigned_worker_id && job.assigned_worker_id !== sess.id) return;
  await env.DB.prepare('DELETE FROM jobs WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(jobId, sess.company_id, sess.building_slug).run();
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
  // Reject any job id already owned by a different tenant (ON CONFLICT guard in upsertJobStmt too).
  // One batched owner lookup + one DB.batch() for every job instead of 2 queries per row.
  const owners = new Map<string, any>();
  const ids = jobs.map((j) => j.id).filter(Boolean);
  for (const part of chunkArr([...new Set(ids)], 80)) {
    const own = await env.DB.prepare(`SELECT id, company_id, building_slug FROM jobs WHERE id IN (${inPlaceholders(part.length)})`).bind(...part).all();
    for (const o of own.results || []) owners.set(o.id, o);
  }
  const stmts: any[] = [];
  for (const j of jobs) {
    if (j.id) {
      const owner = owners.get(j.id);
      if (owner && (owner.company_id !== companyId || owner.building_slug !== buildingSlug)) continue;
    }
    j.company_id = companyId;
    j.building_id = buildingSlug;
    j.shift_id = sh.id;
    stmts.push(upsertJobStmt(env, j));
  }
  if (stmts.length) await env.DB.batch(stmts);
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
    await env.DB.prepare('UPDATE vehicles SET plate_display = ?, model = ?, color = ?, size_class = COALESCE(?, size_class), notes = ?, scratch_notes_json = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(v.plate_display || existing.plate_display, v.model ?? existing.model, v.color ?? existing.color, v.size_class ?? null,
        v.notes ?? existing.notes, JSON.stringify(v.scratch_notes ?? JSON.parse(existing.scratch_notes_json || '[]')), nowMs(), existing.id, sess.company_id, sess.building_slug).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO vehicles (id, company_id, building_slug, plate_key, plate_display, model, color, notes, scratch_notes_json, last_floor_code, last_pillar_code, last_washed_at, seen_count, client_uuid, created_at, updated_at, size_class)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(v.id || uid('vh'), sess.company_id, sess.building_slug, v.plate_key, v.plate_display || v.plate_key,
      v.model || '', v.color || '', v.notes || '', JSON.stringify(v.scratch_notes || []),
      v.last_floor_code ?? null, v.last_pillar_code ?? null, v.last_washed_at ?? null, v.seen_count ?? 0,
      v.client_uuid ?? null, v.created_at ?? nowMs(), nowMs(), v.size_class ?? null).run();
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
async function translateOne(env: Env, text: string, target: Lang, prefetched?: Map<string, string>): Promise<{ text: string; engine: string; covered: boolean }> {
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
  // layer 2: D1 cache (prefetched in one IN(...) query by handleTranslate)
  const hash = await sha256Hex(`${clean}|${target}|v2`);
  const pre = prefetched?.get(hash);
  if (pre) return { text: pre, engine: 'cache', covered: true };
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
  const texts: string[] = Array.isArray(body.texts) ? body.texts.slice(0, 40).map((t: any) => String(t ?? '').slice(0, 800)) : [];
  const target: Lang = body.target === 'ko' ? 'ko' : 'uz';
  // N+1 audit: prefetch every cache row for this batch in one query instead of one SELECT per text.
  const prefetched = new Map<string, string>();
  const wanted = await Promise.all(texts
    .filter((t) => target === 'uz' && t.trim() && hasHangul(t))
    .map(async (t) => ({ t: t.trim(), h: await sha256Hex(`${t.trim()}|${target}|v2`) })));
  for (const part of chunkArr(wanted, 30)) {
    const r = await env.DB.prepare(`SELECT source_hash, target_text FROM translations_cache WHERE target_lang = ? AND source_hash IN (${inPlaceholders(part.length)})`)
      .bind(target, ...part.map((x) => x.h)).all();
    for (const row of r.results || []) if (row.target_text) prefetched.set(row.source_hash, row.target_text);
  }
  const translations = [];
  for (const text of texts) translations.push({ source: text, ...(await translateOne(env, text, target, prefetched)) });
  return json({ translations, target });
}

// ── incremental shift merge ───────────────────────────────────────────────────
/** Night-shift date in KST: a 21:00–03:00 shift that runs past midnight still belongs to the evening it started. */
export function opsShiftDateKST(now = nowMs()): string {
  const kst = new Date(now + 9 * 3600_000);
  if (kst.getUTCHours() < 6) kst.setUTCDate(kst.getUTCDate() - 1);
  return kst.toISOString().slice(0, 10);
}
function kstShiftWindow(date: string): { starts_at: number; ends_at: number } {
  const start = Date.parse(`${date}T21:00:00+09:00`);
  const starts = Number.isFinite(start) ? start : nowMs();
  return { starts_at: starts, ends_at: starts + 6 * 3600_000 };
}

/** Today's active shift for adding cars: reuse the latest shift if it is today's; otherwise create one and reopen a closed shift. */
async function ensureActiveShift(env: Env, sess: any, now = nowMs()): Promise<{ shift: any; created: boolean }> {
  const latest = await latestShiftFor(env, sess.company_id, sess.building_slug);
  const nightDate = opsShiftDateKST(now);
  const today = todayKST();
  if (latest && (latest.date === nightDate || latest.date === today || (!latest.date && latest.created_at && now - Number(latest.created_at) < 14 * 3600_000))) {
    if (latest.status === 'closed') {
      await env.DB.prepare('UPDATE shifts SET status = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
        .bind('active', now, latest.id, sess.company_id, sess.building_slug).run();
      latest.status = 'active';
    }
    return { shift: latest, created: false };
  }
  const id = uid('sh');
  const win = kstShiftWindow(nightDate);
  await env.DB.prepare('INSERT INTO shifts (id, company_id, building_slug, date, starts_at, ends_at, status, raw_dispatch_text, floor_order_json, shift_message, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, sess.company_id, sess.building_slug, nightDate, win.starts_at, win.ends_at, 'active', '', '[]', '', now, now).run();
  const shift = await env.DB.prepare('SELECT * FROM shifts WHERE id = ?').bind(id).first();
  return { shift, created: true };
}

/** Append parsed cars to a shift (merge): existing done cars are never touched, duplicates skipped, only remaining cars re-routed. */
async function appendJobsToShift(
  env: Env, sess: any, shiftRow: any, building: BuildingMap, parsed: ParsedJob[],
  opts: { workerSessionId?: string | null; workerName?: string | null; rawText?: string | null; notify?: boolean } = {},
): Promise<{ added: Job[]; jobs: Job[]; keptDone: number; tailIds: string[] }> {
  const shiftId = shiftRow.id;
  const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
    .bind(shiftId, sess.company_id, sess.building_slug).all();
  const existing: Job[] = (jr.results || []).map(rowToJob);
  const keyOf = (p: { floor: string; pillar: string; plate_key: string | null }) => `${p.floor}|${p.pillar}|${p.plate_key != null ? plateLast4(p.plate_key) : ''}`;
  const existingKeys = new Set(existing.map((j) => keyOf({ floor: j.floor_code, pillar: j.pillar_code, plate_key: j.plate_key })));
  const seen = new Set<string>();
  const fresh = parsed.filter((p) => {
    if (!p.pillar) return false;
    const k = keyOf(p);
    if (existingKeys.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const now = nowMs();
  const maxOrder = existing.reduce((m, j) => Math.max(m, j.route_order || 0), 0);
  const workerSessionId = opts.workerSessionId ?? null;
  const workerName = opts.workerName ?? null;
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
  if (added.length) await env.DB.batch(added.map((j) => upsertJobStmt(env, j)));

  // Re-optimize ONLY the remaining (queued / in-progress) jobs. Completed cars are untouched.
  const merged = mergeRemainingRoute(
    existing.map((j) => ({ id: j.id, floor_code: j.floor_code, pillar_code: j.pillar_code, route_order: j.route_order, status: j.status, done_at: j.done_at })),
    added.map((j) => ({ id: j.id, floor_code: j.floor_code, pillar_code: j.pillar_code, route_order: j.route_order, status: j.status, done_at: j.done_at })),
    building.floor_order ?? building.floors.map((f) => f.code).reverse(),
    zonesByFloor(building),
  );
  const tailIds = merged.tail_ids;
  if (merged.remaining.length) {
    await env.DB.batch(merged.remaining.map((r) => env.DB.prepare('UPDATE jobs SET route_order = ?, route_section = ?, walk_seconds_est = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(r.route_order, r.route_section || null, r.walk_seconds_est ?? 0, now, r.id, sess.company_id, sess.building_slug)));
  }

  const tailSet = new Set(tailIds);
  if (added.length > 0 && opts.notify !== false) {
    const jobForMsg = added[0]?.id ?? null;
    const koSummary = added.map((j) => `${j.floor_code} ${j.pillar_code} ${j.plate || ''}${tailSet.has(j.id) ? ` (${RETURN_TAIL_SECTION})` : ''}`.trim()).join(' · ');
    const uzSummary = `${added.length} ta yangi mashina qo'shildi: ${added.map((j) => `${j.floor_code} ${j.pillar_code} ${j.plate || ''}${tailSet.has(j.id) ? ' — Qaytish' : ''}`.trim()).join(' · ')}`;
    const targets = workerSessionId ? [workerSessionId] : [];
    if (!workerSessionId) {
      const ws = await env.DB.prepare("SELECT id FROM sessions WHERE company_id = ? AND building_slug = ? AND role = 'worker' ORDER BY created_at DESC LIMIT 5").bind(sess.company_id, shiftRow.building_slug).all();
      for (const w of ws.results || []) targets.push(w.id);
    }
    const msgId = uid('ms');
    // Attribute the new-car message to the real caller (manager or worker who added cars via AI).
    const fromRole = sess.role === 'manager' ? 'manager' : 'worker';
    const fromName = sess.name || (fromRole === 'manager' ? '팀장님' : 'Ishchi');
    await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at, to_session_id, read_by_worker, from_session_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(msgId, shiftId, sess.company_id, shiftRow.building_slug, jobForMsg, fromRole, fromName,
        koSummary.slice(0, 500), 'ko', JSON.stringify({ ko: koSummary, uz: uzSummary }), 'new_car', now, workerSessionId, 0, sess.id).run();
    // PIPA: Telegram push payloads never carry plate numbers — floor · pillar (+ tail flag) only.
    const pushLines = added.map((j) => `${j.floor_code} · ${j.pillar_code}${tailSet.has(j.id) ? ' — Qaytish / 복귀' : ''}`);
    const tgText = stripPlatesForPush(`🚗 <b>Yangi mashina!</b>\n${pushLines.join('\n')}\n—————\n${added.length} ta yangi mashina qo'shildi`);
    await pushTelegramToSessions(env, targets, tgText, jobForMsg);
  }
  if (opts.rawText) {
    await env.DB.prepare('UPDATE shifts SET raw_dispatch_text = COALESCE(raw_dispatch_text, \'\') || ? , updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(`\n---\n${redactPlates(opts.rawText)}`, now, shiftId, sess.company_id, sess.building_slug).run();
  }
  const updated = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
    .bind(shiftId, sess.company_id, sess.building_slug).all();
  return {
    added, jobs: (updated.results || []).map(rowToJob),
    keptDone: existing.filter((j) => j.status === 'done').length, tailIds,
  };
}

async function handleShiftMerge(env: Env, shiftId: string, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const text = String(body.text || '').trim().slice(0, 20_000);
  if (!text) return err('text required', 400, 'empty_text');
  const shift = await env.DB.prepare('SELECT * FROM shifts WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(shiftId, sess.company_id, sess.building_slug).first();
  if (!shift) return err('shift not found', 404);
  const building = await getBuilding(env, shift.building_slug);
  if (!building) return err('building missing', 500);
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
  const res = await appendJobsToShift(env, sess, shift, building, parsed.jobs, {
    workerSessionId, workerName, rawText: text, notify: true,
  });
  return json({
    ok: true, added_count: res.added.length, added: res.added.map(rowToJob),
    unresolved: parsed.unresolved, jobs: res.jobs,
    kept_done: res.keptDone, tail_ids: res.tailIds, tail_count: res.tailIds.length, server_time: nowMs(),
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

/* ── v3: team KPIs, 30-day history, attendance, payroll, referral slots ─────── */
function kstDateMinus(days: number, from = todayKST()): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function kstWeekStart(from: string): string {
  const d = new Date(`${from}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

function parseSettings(companyRow: any): { payroll: { monthly_rate: number; daily_rate: number } } {
  let s: any = {};
  try { s = JSON.parse(companyRow?.settings_json || '{}'); } catch { s = {}; }
  const p = s.payroll || {};
  const monthly = Math.max(0, Number(p.monthly_rate) || 0);
  const daily = Math.max(0, Number(p.daily_rate) || 0) || (monthly > 0 ? Math.round(monthly / 26) : 0);
  return { payroll: { monthly_rate: monthly, daily_rate: daily } };
}

function workerRowFromJobs(s: any, jobs: Job[]): ReportWorkerRow {
  const mine = jobs.filter((j) => j.assigned_worker_id === s.id);
  const done = mine.filter((j) => j.status === 'done');
  const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
  const issues = mine.filter((j) => j.status === 'issue').length;
  const doneTotal = done.length + issues;
  return {
    session_id: s.id, name: s.name || 'Crew', role: s.role,
    done: done.length, total: mine.length,
    skipped: mine.filter((j) => j.status === 'skipped').length,
    issues, cant_find: mine.filter((j) => j.status === 'cant_find').length,
    avg_sec: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
    wash_seconds: durs.reduce((a, b) => a + b, 0),
    issue_rate: doneTotal > 0 ? Number(((issues / doneTotal) * 100).toFixed(1)) : 0,
  };
}

function floorRowsFromJobs(jobs: Job[]): ReportFloorRow[] {
  const byFloor = new Map<string, Job[]>();
  for (const j of jobs) { const k = j.floor_code || '—'; if (!byFloor.has(k)) byFloor.set(k, []); byFloor.get(k)!.push(j); }
  return [...byFloor.entries()].map(([floor, list]) => {
    const done = list.filter((j) => j.status === 'done');
    const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
    return {
      floor, total: list.length, done: done.length,
      remaining: list.filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find').length,
      avg_sec: durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null,
    };
  }).sort((a, b) => a.floor.localeCompare(b.floor));
}

async function history30For(env: Env, sess: any) {
  const today = todayKST();
  const cutoff = kstDateMinus(29, today);
  const cutoffMs = nowMs() - 31 * 86400_000;
  const r = await env.DB.prepare(
    `SELECT s.date AS sdate, s.id AS shift_id, j.id AS job_id, j.floor_code, j.pillar_code, j.plate_key, j.model_text,
            j.status, j.duration_sec, j.assigned_worker_id, j.assigned_name
       FROM shifts s JOIN jobs j ON j.shift_id = s.id AND j.company_id = s.company_id AND j.building_slug = s.building_slug
      WHERE s.company_id = ? AND s.building_slug = ? AND (s.date >= ? OR s.created_at >= ?)
      ORDER BY s.date ASC, j.route_order ASC`,
  ).bind(sess.company_id, sess.building_slug, cutoff, cutoffMs).all();
  const rows: any[] = r.results || [];
  const isWorker = !seesAllJobs(sess);
  const scoped = isWorker ? rows.filter((x) => !x.assigned_worker_id || x.assigned_worker_id === sess.id) : rows;

  const dayMap = new Map<string, { total: number; done: number; durSum: number; durN: number; issues: number; workers: Record<string, { done: number; durSum: number; durN: number; issues: number }> }>();
  const plateMap = new Map<string, { model: string; dates: Set<string>; floorCounts: Record<string, number>; pillarCounts: Record<string, number>; last_floor: string; last_pillar: string }>();
  const workerTotals = new Map<string, { name: string; nights: Set<string>; cars: number; durSum: number; durN: number; issues: number; weekly: Map<string, { cars: number; durSum: number; durN: number }> }>();

  for (const x of scoped) {
    const date = x.sdate || today;
    const wid = x.assigned_worker_id || 'unassigned';
    const wname = x.assigned_name || '미배정';
    if (!dayMap.has(date)) dayMap.set(date, { total: 0, done: 0, durSum: 0, durN: 0, issues: 0, workers: {} });
    const d = dayMap.get(date)!;
    d.total++;
    if (!d.workers[wid]) d.workers[wid] = { done: 0, durSum: 0, durN: 0, issues: 0 };
    const dw = d.workers[wid];
    if (x.status === 'done') {
      d.done++; dw.done++;
      const dur = x.duration_sec || 0;
      if (dur > 0) { d.durSum += dur; d.durN++; dw.durSum += dur; dw.durN++; }
    }
    if (x.status === 'issue') { d.issues++; dw.issues++; }

    if (x.status === 'done' || x.status === 'in_progress' || x.status === 'queued') {
      // only assigned workers count toward per-worker 30-day KPIs
      if (x.assigned_worker_id) {
        if (!workerTotals.has(wid)) workerTotals.set(wid, { name: wname, nights: new Set(), cars: 0, durSum: 0, durN: 0, issues: 0, weekly: new Map() });
        const wt = workerTotals.get(wid)!;
        wt.nights.add(date);
        if (x.status === 'done') {
          wt.cars++; const dur = x.duration_sec || 0;
          if (dur > 0) { wt.durSum += dur; wt.durN++; }
          // week bucket (Monday-based week start)
          const dt = new Date(`${date}T00:00:00Z`);
          const dow = (dt.getUTCDay() + 6) % 7;
          dt.setUTCDate(dt.getUTCDate() - dow);
          const wk = dt.toISOString().slice(0, 10);
          if (!wt.weekly.has(wk)) wt.weekly.set(wk, { cars: 0, durSum: 0, durN: 0 });
          const wb = wt.weekly.get(wk)!; wb.cars++; if (dur > 0) { wb.durSum += dur; wb.durN++; }
        }
        if (x.status === 'issue') wt.issues++;
      }
    }

    if (x.plate_key) {
      const pk = String(x.plate_key);
      if (!plateMap.has(pk)) plateMap.set(pk, { model: x.model_text || '', dates: new Set(), floorCounts: {}, pillarCounts: {}, last_floor: x.floor_code || '', last_pillar: x.pillar_code || '' });
      const pm = plateMap.get(pk)!;
      pm.dates.add(date);
      pm.floorCounts[x.floor_code || ''] = (pm.floorCounts[x.floor_code || ''] || 0) + 1;
      pm.pillarCounts[x.pillar_code || ''] = (pm.pillarCounts[x.pillar_code || ''] || 0) + 1;
      pm.last_floor = x.floor_code || pm.last_floor; pm.last_pillar = x.pillar_code || pm.last_pillar;
      if (!pm.model && x.model_text) pm.model = x.model_text;
    }
  }

  const topKey = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const days = [...dayMap.entries()].map(([date, d]) => ({
    date, total: d.total, done: d.done,
    avg_sec: d.durN ? Math.round(d.durSum / d.durN) : null,
    issues: d.issues,
    workers: Object.fromEntries(Object.entries(d.workers).map(([id, w]) => [id, { done: w.done, avg_sec: w.durN ? Math.round(w.durSum / w.durN) : null, issues: w.issues }])),
  })).sort((a, b) => a.date.localeCompare(b.date));

  const worker_totals = [...workerTotals.entries()].map(([id, w]) => ({
    id, name: w.name, nights: w.nights.size, cars: w.cars,
    avg_sec: w.durN ? Math.round(w.durSum / w.durN) : null,
    issues: w.issues,
    issue_rate: w.cars + w.issues > 0 ? Number(((w.issues / (w.cars + w.issues)) * 100).toFixed(1)) : 0,
    weekly: [...w.weekly.entries()].map(([week_start, b]) => ({ week_start, cars: b.cars, avg_sec: b.durN ? Math.round(b.durSum / b.durN) : null })).sort((a, b) => a.week_start.localeCompare(b.week_start)),
  }));

  const rotation = [...plateMap.entries()].map(([plate_key, p]) => {
    const dates = [...p.dates].sort();
    const spanDays = dates.length >= 2 ? Math.round((new Date(`${dates[dates.length - 1]}T00:00:00Z`).getTime() - new Date(`${dates[0]}T00:00:00Z`).getTime()) / 86400_000) : 0;
    return {
      plate_key, model: p.model, dates_seen: dates.slice(-8), times_seen: dates.length,
      last_floor: p.last_floor, last_pillar: p.last_pillar,
      typical_floor: topKey(p.floorCounts), typical_pillar: topKey(p.pillarCounts),
      weekly_repeat: dates.length >= 2 && spanDays >= 5,
    };
  }).sort((a, b) => b.times_seen - a.times_seen);

  return { days, worker_totals, rotation };
}

interface AttendanceDbRow { session_id: string; name: string; date: string; status: 'present' | 'sick' | 'absent' | string; note: string | null; updated_at?: number }
async function attendanceFor(env: Env, sess: any, month: string): Promise<AttendanceDbRow[]> {
  const r = await env.DB.prepare('SELECT session_id, worker_name, date, status, note, updated_at FROM worker_attendance WHERE company_id = ? AND building_slug = ? AND date LIKE ? ORDER BY date ASC')
    .bind(sess.company_id, sess.building_slug, `${month}-%`).all();
  return (r.results || []).map((x: any): AttendanceDbRow => ({ session_id: x.session_id, name: x.worker_name || 'Crew', date: x.date, status: x.status, note: x.note || null, updated_at: x.updated_at }));
}

function payrollRows(workers: Array<{ id: string; name: string }>, attendance: Array<{ session_id: string; date: string; status: string }>, month: string, settings: { monthly_rate: number; daily_rate: number }): ReportPayrollRow[] {
  return workers.map((w) => {
    const rows = attendance.filter((a) => a.session_id === w.id && a.date.startsWith(month));
    const present = rows.filter((a) => a.status === 'present').length;
    const sick = rows.filter((a) => a.status === 'sick').length;
    const absent = rows.filter((a) => a.status === 'absent').length;
    const daily = settings.daily_rate;
    const base = settings.monthly_rate > 0 ? settings.monthly_rate : daily * (present + sick + absent);
    const deduction = (sick + absent) * daily;
    return {
      session_id: w.id, name: w.name, present_days: present, sick_days: sick, absent_days: absent,
      monthly_rate: settings.monthly_rate, daily_rate: daily, deduction, net: Math.max(0, base - deduction),
    };
  });
}

async function handleTeam(env: Env, sess: any): Promise<Response> {
  const companyRow = await env.DB.prepare('SELECT * FROM companies WHERE id = ?').bind(sess.company_id).first();
  const settings = parseSettings(companyRow);
  const bonusSlots = Number(companyRow?.referral_bonus_slots || 0);
  const sr = await env.DB.prepare('SELECT id, name, role, lang, last_seen_at, created_at, demo FROM sessions WHERE company_id = ? AND building_slug = ? ORDER BY created_at ASC')
    .bind(sess.company_id, sess.building_slug).all();
  const sessionRows: any[] = sr.results || [];
  const shiftRow = await latestShiftFor(env, sess.company_id, sess.building_slug);
  let jobs: Job[] = [];
  if (shiftRow) {
    const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
      .bind(shiftRow.id, sess.company_id, sess.building_slug).all();
    jobs = visibleJobsFor((jr.results || []).map(rowToJob), sess);
  }
  const today = todayKST();
  const month = today.slice(0, 7);
  const attendanceAll = await attendanceFor(env, sess, month);
  const attendance_today = attendanceAll.filter((a) => a.date === today);
  const history30 = await history30For(env, sess);

  const members = sessionRows.map((s) => {
    const wr = workerRowFromJobs(s, jobs);
    const att = attendance_today.find((a) => a.session_id === s.id);
    return {
      id: s.id, name: s.name || 'Crew', role: s.role, lang: s.lang, last_seen_at: s.last_seen_at,
      done: wr.done, total: wr.total, skipped: wr.skipped, issues: wr.issues, cant_find: wr.cant_find,
      avg_sec: wr.avg_sec, wash_seconds: wr.wash_seconds, issue_rate: wr.issue_rate,
      attendance: att ? att.status : 'none',
      history30: history30.worker_totals.find((h: any) => h.id === s.id) || null,
    };
  });
  const workers = sessionRows.filter((s) => s.role === 'worker');
  const workerCount = workers.length;
  const payroll = payrollRows(workers.map((w) => ({ id: w.id, name: w.name || 'Crew' })), attendanceAll, month, settings.payroll);
  const historyDays = history30.days.filter((d: any) => d.date.startsWith(month));
  const monthTotals = {
    days: historyDays.length,
    cars: historyDays.reduce((a: number, d: any) => a + d.total, 0),
    done: historyDays.reduce((a: number, d: any) => a + d.done, 0),
    avg_sec: (() => { const ds = historyDays.map((d: any) => d.avg_sec).filter(Boolean) as number[]; return ds.length ? Math.round(ds.reduce((a, b) => a + b, 0) / ds.length) : null; })(),
    hours: Number((historyDays.reduce((a: number, d: any) => a + (d.avg_sec || 0) * d.done, 0) / 3600).toFixed(1)),
  };
  const holidays = upcomingHolidays(today, 3).map((h: any) => ({ ...h, weekday: new Date(`${h.date}T00:00:00Z`).getUTCDay() }));
  const referralCode = String(sess.company_id || '').slice(-8).toUpperCase();
  return json({
    members, shift: shiftRow ? rowToShift(shiftRow) : null, jobs,
    payroll_settings: settings.payroll,
    attendance: { today: attendance_today, month: attendanceAll },
    history30: { days: history30.days, worker_totals: history30.worker_totals, rotation: history30.rotation.slice(0, 40) },
    month: { month, days: historyDays, totals: monthTotals },
    referral: {
      bonus_slots: bonusSlots, max_workers: 5 + bonusSlots, worker_count: workerCount,
      free_slots: 5, referral_code: referralCode,
      referral_link: `${env.APP_BASE_URL || CANONICAL_ORIGIN}/?ref=${encodeURIComponent(referralCode)}`,
    },
    holidays,
    server_time: nowMs(),
  });
}

async function handleAttendance(env: Env, request: Request, sess: any): Promise<Response> {
  if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
  const body: any = await request.json().catch(() => ({}));
  const sessionId = String(body.session_id || body.worker_session_id || '');
  const date = String(body.date || todayKST()).slice(0, 10);
  const status = String(body.status || '');
  if (!sessionId) return err('session_id required', 400);
  if (!['present', 'sick', 'absent'].includes(status)) return err('status must be present | sick | absent', 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return err('date must be YYYY-MM-DD', 400);
  const worker = await env.DB.prepare('SELECT id, name FROM sessions WHERE id = ? AND company_id = ? AND building_slug = ?')
    .bind(sessionId, sess.company_id, sess.building_slug).first();
  if (!worker) return err('worker not found', 404);
  const now = nowMs();
  const existing = await env.DB.prepare('SELECT id FROM worker_attendance WHERE company_id = ? AND building_slug = ? AND session_id = ? AND date = ?')
    .bind(sess.company_id, sess.building_slug, sessionId, date).first();
  if (existing) {
    await env.DB.prepare('UPDATE worker_attendance SET status = ?, note = ?, recorded_by = ?, updated_at = ? WHERE id = ?')
      .bind(status, body.note ? String(body.note).slice(0, 200) : null, sess.id, now, existing.id).run();
  } else {
    await env.DB.prepare('INSERT INTO worker_attendance (id, company_id, building_slug, session_id, worker_name, date, status, note, recorded_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('at'), sess.company_id, sess.building_slug, sessionId, worker.name || 'Crew', date, status, body.note ? String(body.note).slice(0, 200) : null, sess.id, now, now).run();
  }
  const month = date.slice(0, 7);
  return json({ ok: true, attendance: await attendanceFor(env, sess, month) });
}

async function handleTeamSettings(env: Env, request: Request, sess: any): Promise<Response> {
  if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
  const body: any = await request.json().catch(() => ({}));
  const companyRow = await env.DB.prepare('SELECT * FROM companies WHERE id = ?').bind(sess.company_id).first();
  let settingsJson: any = {};
  try { settingsJson = JSON.parse(companyRow?.settings_json || '{}'); } catch { settingsJson = {}; }
  const prev = parseSettings(companyRow).payroll;
  const monthly = body.monthly_rate !== undefined ? Math.max(0, Math.round(Number(body.monthly_rate) || 0)) : prev.monthly_rate;
  const dailyInput = body.daily_rate !== undefined ? Math.max(0, Math.round(Number(body.daily_rate) || 0)) : 0;
  const daily = dailyInput || prev.daily_rate || (monthly > 0 ? Math.round(monthly / 26) : 0);
  settingsJson.payroll = { monthly_rate: monthly, daily_rate: daily };
  await env.DB.prepare('UPDATE companies SET settings_json = ? WHERE id = ?').bind(JSON.stringify(settingsJson), sess.company_id).run();
  return json({ ok: true, payroll_settings: settingsJson.payroll });
}

async function handleShareBonus(env: Env, sess: any): Promise<Response> {
  if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
  const companyRow = await env.DB.prepare('SELECT referral_bonus_slots FROM companies WHERE id = ?').bind(sess.company_id).first();
  const current = Number(companyRow?.referral_bonus_slots || 0);
  const next = Math.max(current, 3);
  if (next !== current) {
    await env.DB.prepare('UPDATE companies SET referral_bonus_slots = ? WHERE id = ?').bind(next, sess.company_id).run();
  }
  const wc = await env.DB.prepare("SELECT COUNT(*) AS c FROM sessions WHERE company_id = ? AND building_slug = ? AND role = 'worker' AND demo = 0")
    .bind(sess.company_id, sess.building_slug).first();
  return json({ ok: true, newly_granted: next > current, bonus_slots: next, max_workers: 5 + next, worker_count: Number(wc?.c || 0), referral_code: String(sess.company_id || '').slice(-8).toUpperCase() });
}

// ── photos (R2) ───────────────────────────────────────────────────────────────
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const PHOTO_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
/** Magic-byte sniffing for uploads (never trust the client MIME alone). */
function sniffImageMime(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  if (bytes.length >= 12 && String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) === 'ftyp') {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) return 'image/heic';
  }
  return '';
}
const EXTRACT_MIME_CHECK: Record<string, (mime: string) => boolean> = {
  png: (m) => m.startsWith('image/'), jpg: (m) => m.startsWith('image/'), jpeg: (m) => m.startsWith('image/'),
  webp: (m) => m.startsWith('image/'), heic: (m) => m.startsWith('image/'), heif: (m) => m.startsWith('image/'),
  xlsx: (m) => /spreadsheetml|zip|octet-stream/.test(m),
  csv: (m) => /csv|text\/plain|ms-excel|octet-stream/.test(m),
  pdf: (m) => m.includes('pdf'),
  txt: (m) => /text\/|octet-stream/.test(m),
};

async function handlePhotoUpload(env: Env, request: Request, sess: any): Promise<Response> {
  const form: any = await request.formData().catch(() => null);
  const file: any = form?.get?.('file');
  if (!file || typeof file === 'string') return err('file required', 400, 'no_file');
  const size = Number(file.size ?? 0);
  if (size <= 0) return err('file required', 400, 'no_file');
  if (size > MAX_UPLOAD_BYTES) return err('file too large (max 10 MB)', 413, 'too_large');
  const declaredRaw = String(file.type || '').toLowerCase();
  const declared = declaredRaw === 'image/jpg' ? 'image/jpeg' : declaredRaw;
  if (declared && !PHOTO_MIME_TYPES.has(declared)) return err('unsupported file type (JPG, PNG, WebP, HEIC)', 415, 'unsupported_file_type');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffImageMime(bytes);
  // Magic bytes must prove this is a real image — never trust the declared MIME alone.
  if (!sniffed || !PHOTO_MIME_TYPES.has(sniffed)) return err('unsupported file type (JPG, PNG, WebP, HEIC)', 415, 'unsupported_file_type');
  const ct = sniffed;
  const jobId = String(form.get('job_id') || '');
  const rawKind = String(form.get('kind') || 'before');
  const kind = ['before', 'after', 'scratch', 'issue', 'key'].includes(rawKind) ? rawKind : 'before';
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
  const ext = ct === 'image/png' ? 'png' : ct === 'image/webp' ? 'webp' : ct === 'image/heic' || ct === 'image/heif' ? 'heic' : 'jpg';
  const id = uid('ph');
  const r2Key = `np/${sess.company_id}/${sess.building_slug}/${job.shift_id}/${jobId}/${id}.${ext}`;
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
  return new Response(body, { headers: { 'content-type': photo.content_type || 'image/jpeg', 'cache-control': 'private, max-age=3600', ...cors(), ...SECURITY_HEADERS } });
}

// ── v3: /api/tts — real neural speech audio for Learn (Uzbek + Korean), R2 + edge cached ──────
async function handleTts(env: Env, request: Request, url: URL): Promise<Response> {
  let text = url.searchParams.get('text') || '';
  let langParam = url.searchParams.get('lang') || 'uz';
  if (request.method === 'POST') {
    const body: any = await request.json().catch(() => ({}));
    if (!text) text = String(body?.text || '');
    if (!url.searchParams.get('lang') && body?.lang) langParam = String(body.lang);
  }
  const lang: Lang = /^ko/i.test(langParam) ? 'ko' : 'uz';
  const clean = String(text).replace(/\s+/g, ' ').trim().slice(0, TTS_MAX_CHARS);
  if (!clean) return err('text required', 400, 'empty_text');

  const cache = (globalThis as any).caches?.default;
  const cacheKey = new Request(`${url.origin}/api/tts?lang=${lang}&text=${encodeURIComponent(clean)}`, { method: 'GET' });
  if (cache && request.method === 'GET') {
    try { const hit = await cache.match(cacheKey); if (hit) return hit; } catch { /* cache unavailable */ }
  }

  const audio = await ttsAudio(env, clean, lang);
  if (!audio) return err('tts_unavailable', 502, 'tts_failed');
  const headers: Record<string, string> = {
    'content-type': 'audio/mpeg',
    'content-length': String(audio.bytes.length),
    'cache-control': 'public, max-age=31536000, immutable',
    'x-tts-engine': audio.engine,
    'x-tts-voice': audio.voice,
    'x-tts-lang': lang,
    ...cors(),
  };
  // Public TTS audio: uncached by the browser cache layer is fine, but add nosniff etc. too.
  const res = new Response(request.method === 'HEAD' ? null : (audio.bytes as any), { status: 200, headers: { ...headers, ...SECURITY_HEADERS } });
  if (cache && request.method === 'GET') { try { await cache.put(cacheKey, res.clone()); } catch { /* best-effort */ } }
  return res;
}

// ── buildings / invites / replies ─────────────────────────────────────────────
async function handleBuildingsGet(env: Env, sess: any): Promise<Response> {
  const cbRows = await env.DB.prepare(
    `SELECT b.* FROM company_buildings cb JOIN buildings b ON b.slug = cb.building_slug WHERE cb.company_id = ? ORDER BY cb.created_at ASC`,
  ).bind(sess.company_id).all();
  let buildings = (cbRows.results || []).map(rowToBuilding);
  const active = await getBuilding(env, sess.building_slug);
  if (active && !buildings.some((b: BuildingMap) => b.slug === active.slug)) buildings = [active, ...buildings];
  return json({ ok: true, active: sess.building_slug, buildings }, 200, { 'cache-control': 'private, max-age=120, stale-while-revalidate=600' });
}

async function handleBuildingCreate(env: Env, request: Request, sess: any): Promise<Response> {
  if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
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
  // Rotating the crew invite code is a manager action: a worker must not be able to lock teammates out.
  if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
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

// ── v3: reports (.xlsx / .hwpx / printable HTML) ────────────────────────────
function jobToReportRow(j: Job, nameById: Map<string, string>): ReportJobRow {
  return {
    floor_code: j.floor_code, pillar_code: j.pillar_code, plate: j.plate, model: j.model_text || '',
    tags: j.tags || [], status: j.status,
    worker: j.assigned_name || (j.assigned_worker_id ? (nameById.get(j.assigned_worker_id) || '') : ''),
    started_at: j.started_at ?? null, done_at: j.done_at ?? null, duration_sec: j.duration_sec ?? null,
  };
}

function kstMonthLastDay(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function buildDailyBreakdown(rows: Array<{ date: string; job: Job }>, att: AttendanceDbRow[]): ReportDayRow[] {
  const map = new Map<string, { total: number; done: number; durSum: number; durN: number; issues: number }>();
  for (const { date, job } of rows) {
    if (!map.has(date)) map.set(date, { total: 0, done: 0, durSum: 0, durN: 0, issues: 0 });
    const d = map.get(date)!;
    d.total++;
    if (job.status === 'issue') d.issues++;
    if (job.status === 'done') {
      d.done++;
      if ((job.duration_sec || 0) > 0) { d.durSum += job.duration_sec!; d.durN++; }
    }
  }
  return [...map.entries()].map(([date, d]) => ({
    date, total: d.total, done: d.done,
    avg_sec: d.durN ? Math.round(d.durSum / d.durN) : null,
    hours: Number((((d.durN ? d.durSum / d.durN : 0) * d.done) / 3600).toFixed(1)),
    issues: d.issues,
    present: att.filter((a) => a.date === date && a.status === 'present').length,
    sick: att.filter((a) => a.date === date && a.status === 'sick').length,
    absent: att.filter((a) => a.date === date && a.status === 'absent').length,
  })).sort((a, b) => a.date.localeCompare(b.date));
}

function buildWeeklyBreakdown(rows: Array<{ date: string; job: Job }>): ReportWeekRow[] {
  const map = new Map<string, { week_start: string; week_end: string; days: Set<string>; total: number; done: number; durSum: number; durN: number; issues: number }>();
  for (const { date, job } of rows) {
    const ws = kstWeekStart(date);
    const we = kstDateMinus(-6, ws);
    if (!map.has(ws)) map.set(ws, { week_start: ws, week_end: we, days: new Set(), total: 0, done: 0, durSum: 0, durN: 0, issues: 0 });
    const w = map.get(ws)!;
    w.days.add(date); w.total++;
    if (job.status === 'issue') w.issues++;
    if (job.status === 'done') {
      w.done++;
      if ((job.duration_sec || 0) > 0) { w.durSum += job.duration_sec!; w.durN++; }
    }
  }
  return [...map.values()].map((w) => ({
    week_start: w.week_start, week_end: w.week_end, days: w.days.size, total: w.total, done: w.done,
    avg_sec: w.durN ? Math.round(w.durSum / w.durN) : null,
    hours: Number((((w.durN ? w.durSum / w.durN : 0) * w.done) / 3600).toFixed(1)),
    issues: w.issues,
  })).sort((a, b) => a.week_start.localeCompare(b.week_start));
}

async function attendanceForRange(env: Env, sess: any, start: string, end: string): Promise<AttendanceDbRow[]> {
  const r = await env.DB.prepare('SELECT session_id, worker_name, date, status, note, updated_at FROM worker_attendance WHERE company_id = ? AND building_slug = ? AND date >= ? AND date <= ? ORDER BY date ASC')
    .bind(sess.company_id, sess.building_slug, start, end).all();
  return (r.results || []).map((x: any): AttendanceDbRow => ({ session_id: x.session_id, name: x.worker_name || 'Crew', date: x.date, status: x.status, note: x.note || null, updated_at: x.updated_at }));
}

async function buildReportBundle(env: Env, sess: any, kind: 'daily' | 'weekly' | 'monthly', period: string | null, lang: ReportLang = 'ko'): Promise<ReportBundle | null> {
  const today = todayKST();
  let date: string;
  let month: string;
  let start: string;
  let end: string;
  if (kind === 'daily') {
    date = /^\d{4}-\d{2}-\d{2}$/.test(period || '') ? period! : today;
    month = date.slice(0, 7);
    start = date; end = date;
  } else if (kind === 'weekly') {
    start = kstWeekStart(/^\d{4}-\d{2}-\d{2}$/.test(period || '') ? period! : today);
    end = kstDateMinus(-6, start);
    date = start; month = start.slice(0, 7);
  } else {
    month = /^\d{4}-\d{2}$/.test(period || '') ? period! : today.slice(0, 7);
    start = `${month}-01`;
    end = kstMonthLastDay(month);
    date = today.startsWith(month) ? today : start;
  }
  const companyRow = await env.DB.prepare('SELECT * FROM companies WHERE id = ?').bind(sess.company_id).first();
  const building = await getBuilding(env, sess.building_slug);
  if (!building) return null;
  const settings = parseSettings(companyRow);
  const sr = await env.DB.prepare('SELECT id, name, role FROM sessions WHERE company_id = ? AND building_slug = ? ORDER BY created_at ASC')
    .bind(sess.company_id, sess.building_slug).all();
  const sessionRows: any[] = sr.results || [];
  const nameById = new Map<string, string>(sessionRows.map((s: any) => [s.id, s.name || 'Crew']));

  // Period jobs — daily: that day's shift; weekly/monthly: EVERY shift in the whole range.
  let shiftRow: any = null;
  let periodPairs: Array<{ date: string; job: Job }> = [];
  if (kind === 'daily') {
    shiftRow = await env.DB.prepare('SELECT * FROM shifts WHERE company_id = ? AND building_slug = ? AND date = ? ORDER BY created_at DESC LIMIT 1')
      .bind(sess.company_id, sess.building_slug, date).first();
    if (!shiftRow && date === today) shiftRow = await latestShiftFor(env, sess.company_id, sess.building_slug);
    if (shiftRow) {
      const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
        .bind(shiftRow.id, sess.company_id, sess.building_slug).all();
      const jobs = visibleJobsFor<Job>((jr.results || []).map(rowToJob), sess);
      periodPairs = jobs.map((j) => ({ date: String(shiftRow.date || date), job: j }));
    }
  } else {
    const r = await env.DB.prepare(
      `SELECT s.date AS sdate, j.* FROM shifts s JOIN jobs j ON j.shift_id = s.id AND j.company_id = s.company_id AND j.building_slug = s.building_slug
        WHERE s.company_id = ? AND s.building_slug = ? AND s.date >= ? AND s.date <= ? ORDER BY s.date ASC, j.route_order ASC LIMIT 2500`,
    ).bind(sess.company_id, sess.building_slug, start, end).all();
    let pairs: Array<{ date: string; job: Job }> = ((r.results as any[]) || []).map((x: any) => ({ date: String(x.sdate || start), job: rowToJob(x) }));
    if (!seesAllJobs(sess)) {
      const allowed = new Set(visibleJobsFor<Job>(pairs.map((p) => p.job), sess).map((j) => j.id));
      pairs = pairs.filter((p) => allowed.has(p.job.id));
    }
    periodPairs = pairs;
    if (kind === 'weekly') {
      shiftRow = await env.DB.prepare('SELECT * FROM shifts WHERE company_id = ? AND building_slug = ? AND date = ? ORDER BY created_at DESC LIMIT 1')
        .bind(sess.company_id, sess.building_slug, date).first();
    }
  }
  const targetPairs = periodPairs;
  const targetJobs = targetPairs.map((p) => p.job);

  // Attendance: full range for the report + calendar month for payroll deductions.
  const attMonth = await attendanceFor(env, sess, month);
  const attRange = kind === 'monthly' ? attMonth : kind === 'daily' ? await attendanceForRange(env, sess, date, date) : await attendanceForRange(env, sess, start, end);
  const attendance_month: ReportAttendanceRow[] = attMonth.map((a) => ({ session_id: a.session_id, name: a.name, date: a.date, status: a.status as any, note: a.note }));
  const attendance_range: ReportAttendanceRow[] = attRange.map((a) => ({ session_id: a.session_id, name: a.name, date: a.date, status: a.status as any, note: a.note }));
  const workerSessions = sessionRows.filter((s) => s.role === 'worker');
  // Demo sessions that started as a manager have no worker sessions — the demo crew row is the session itself.
  const crewRows = workerSessions.length ? workerSessions : (sess.demo ? sessionRows : []);
  const attendance_today: ReportAttendanceRow[] = crewRows.map((s) => {
    const rec = attRange.find((a) => a.session_id === s.id && a.date === date);
    return { session_id: s.id, name: s.name || 'Crew', date, status: (rec?.status || 'none') as any, note: rec?.note || null };
  });
  const attendance_summary: ReportAttendanceSummary[] = crewRows.map((w) => {
    const rows = attRange.filter((a) => a.session_id === w.id);
    return {
      session_id: w.id, name: w.name || 'Crew',
      present_days: rows.filter((a) => a.status === 'present').length,
      sick_days: rows.filter((a) => a.status === 'sick').length,
      absent_days: rows.filter((a) => a.status === 'absent').length,
      recorded_days: rows.length,
    };
  });
  const payroll = payrollRows(crewRows.map((w) => ({ id: w.id, name: w.name || 'Crew' })), attMonth, month, settings.payroll);

  // Breakdowns (daily rows for weekly + monthly reports; weekly rows for monthly reports)
  const daily_breakdown = buildDailyBreakdown(targetPairs, attRange);
  const weekly_breakdown = buildWeeklyBreakdown(targetPairs);
  const doneJobs = targetJobs.filter((j) => j.status === 'done');
  const doneDurs = doneJobs.map((j) => j.duration_sec || 0).filter((d) => d > 0);
  const summary: ReportSummary = {
    cars: targetJobs.length,
    done: doneJobs.length,
    remaining: Math.max(0, targetJobs.length - doneJobs.length),
    avg_sec: doneDurs.length ? Math.round(doneDurs.reduce((a, b) => a + b, 0) / doneDurs.length) : null,
    hours: Number((doneDurs.reduce((a, b) => a + b, 0) / 3600).toFixed(1)),
    issues: targetJobs.filter((j) => j.status === 'issue').length,
    days: daily_breakdown.length,
  };

  const workers_period = sessionRows.map((s) => workerRowFromJobs(s, targetJobs));
  const floors_period = floorRowsFromJobs(targetJobs);
  const monthDays = daily_breakdown;
  const monthTotals = { days: summary.days, cars: summary.cars, done: summary.done, avg_sec: summary.avg_sec, hours: summary.hours };

  const upcoming = upcomingHolidays(date, 2);
  const offToday = nightOffFor(date);
  let holiday_note: string | null = null;
  if (lang === 'uz') {
    if (offToday) holiday_note = `${offToday.name_uz} (${offToday.date}) oldingi tun — bugun kechqurun (${offToday.night_off_date}) dam olish`;
    else if (upcoming.length) holiday_note = `${upcoming[0].date} ${upcoming[0].name_uz} → ${upcoming[0].night_off_date} tuni dam olish`;
  } else {
    if (offToday) holiday_note = `${offToday.name_ko}(${offToday.date}) 전날 — 오늘 밤(${offToday.night_off_date}) 야간 휴무`;
    else if (upcoming.length) holiday_note = `${upcoming[0].date} ${upcoming[0].name_ko} → ${upcoming[0].night_off_date} 야간 휴무`;
  }

  const reportJobs = targetJobs.slice(0, 800);
  return {
    kind, date, month, lang,
    period_start: start, period_end: end,
    company_name: companyRow?.name || '', company_name_ko: companyRow?.name_ko || companyRow?.name || '',
    building_name: building.name_ko ? `${building.name_ko}` : building.name,
    generated_at: nowMs(),
    shift: shiftRow ? { date: shiftRow.date || date, status: shiftRow.status, starts_at: shiftRow.starts_at || 0, ends_at: shiftRow.ends_at || 0 } : null,
    jobs: reportJobs.map((j) => jobToReportRow(j, nameById)),
    workers_today: workers_period, workers_month: workers_period, workers_period,
    floors_today: floors_period, floors_month: floors_period, floors_period,
    attendance_today, attendance_month, attendance_range, attendance_summary, payroll,
    month_days: monthDays, month_jobs_count: targetJobs.length, month_totals: monthTotals,
    daily_breakdown, weekly_breakdown, summary,
    payroll_settings: settings.payroll, holiday_note,
  };
}

async function handleReport(env: Env, kind: 'daily' | 'weekly' | 'monthly', ext: string, url: URL, sess: any): Promise<Response> {
  if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
  const period = kind === 'daily' ? url.searchParams.get('date') : kind === 'weekly' ? url.searchParams.get('week') : url.searchParams.get('month');
  const lang: ReportLang = url.searchParams.get('lang') === 'uz' ? 'uz' : 'ko';
  const bundle = await buildReportBundle(env, sess, kind, period, lang);
  if (!bundle) return err('report data not available', 404);
  const base = kind === 'daily' ? `NightOps_Report_${bundle.date}` : kind === 'weekly' ? `NightOps_Weekly_${bundle.date}` : `NightOps_Monthly_${bundle.month}`;
  const headers: Record<string, string> = { ...cors(), 'cache-control': 'no-store' };
  if (ext === 'xlsx') {
    const bytes = reportXlsx(bundle);
    return new Response(bytes as any, { headers: { ...headers, 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${base}.xlsx"` } });
  }
  if (ext === 'hwpx') {
    const bytes = reportHwpx(bundle);
    return new Response(bytes as any, { headers: { ...headers, 'content-type': 'application/hwp+zip', 'content-disposition': `attachment; filename="${base}.hwpx"` } });
  }
  if (ext === 'pdf') {
    const bytes = await reportPdf(bundle);
    const periodKey = kind === 'monthly' ? bundle.month : bundle.date;
    const filename = `nightops-report-${kind}-${periodKey}.pdf`;
    return new Response(bytes as any, { headers: { ...headers, 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${filename}"` } });
  }
  if (ext === 'html') {
    const qs = new URLSearchParams(url.searchParams);
    qs.delete('autoprint');
    bundle.pdf_href = `/api/reports/${kind}.pdf?${qs.toString()}`;
    return new Response(reportHtml(bundle), { headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } });
  }
  return err('unknown report format', 400);
}

// ── v3: NightOps AI chat (strictly tenant-isolated context, 30-day memory) ───
async function applyReroute(env: Env, sess: any, floor: string, pillar: string): Promise<{ applied: boolean; moved: number; reason?: string }> {
  const shiftRow = await latestShiftFor(env, sess.company_id, sess.building_slug);
  if (!shiftRow) return { applied: false, moved: 0, reason: 'no_shift' };
  const building = await getBuilding(env, sess.building_slug);
  if (!building) return { applied: false, moved: 0, reason: 'no_building' };
  const validFloor = building.floors.some((f: any) => f.code === floor);
  if (!validFloor || !/^[A-F]\d{1,2}$/.test(pillar)) return { applied: false, moved: 0, reason: 'invalid_target' };
  const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
    .bind(shiftRow.id, sess.company_id, sess.building_slug).all();
  const all: Job[] = (jr.results || []).map(rowToJob);
  const visible = visibleJobsFor(all, sess);
  const queued = visible.filter((j) => j.status === 'queued');
  if (!queued.length) return { applied: false, moved: 0, reason: 'no_remaining' };
  const rest = all.filter((j) => j.status !== 'queued');
  const maxOrder = rest.reduce((m, j) => Math.max(m, j.route_order || 0), 0);
  const res = optimizeRoute({
    jobs: queued,
    floorOrder: building.floor_order ?? building.floors.map((f) => f.code).reverse(),
    zonesByFloor: zonesByFloor(building), serpentine: true,
    workerStart: { floor_code: floor, pillar_code: pillar }, startFromMyFloor: true,
  });
  const now = nowMs();
  if (res.ordered.length) {
    await env.DB.batch(res.ordered.map((o, i) => env.DB.prepare('UPDATE jobs SET route_order = ?, route_section = ?, walk_seconds_est = ?, updated_at = ? WHERE id = ? AND company_id = ? AND building_slug = ?')
      .bind(maxOrder + i + 1, o.route_section || null, o.walk_seconds_est ?? 0, now, o.job.id, sess.company_id, sess.building_slug)));
  }
  return { applied: true, moved: res.ordered.length };
}

function aiUserKey(sess: any): string {
  return sess?.user_id ? String(sess.user_id) : `s:${sess?.id || 'demo'}`;
}

export function aiConversationTitle(message: string, hasImage: boolean, lang: Lang): string {
  const clean = String(message || '').replace(/\s+/g, ' ').trim();
  if (clean) return clean.slice(0, 60);
  if (hasImage) return lang === 'ko' ? '사진으로 차량 찾기' : 'Rasm bilan mashina topish';
  return lang === 'ko' ? '새 대화' : 'Yangi suhbat';
}

/** Parse an optional photo attached to /api/ai/chat (data URL or raw base64). Returns null when invalid/too big. */
export function parseAiImage(body: any): { data: string; mime: string } | null {
  let raw = typeof body?.image_data === 'string' ? body.image_data.trim() : '';
  if (!raw) return null;
  let mime = String(body?.image_mime || '').toLowerCase().trim();
  const dm = raw.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,(.*)$/i);
  if (dm) { mime = dm[1].toLowerCase(); raw = dm[2]; }
  raw = raw.replace(/\s+/g, '');
  if (!raw || !/^[A-Za-z0-9+/=]+$/.test(raw)) return null;
  if (raw.length > 6_500_000) return null; // ≈ 4.8 MB binary
  if (!/^image\/(jpeg|jpg|png|webp|heic|heif)$/.test(mime)) mime = 'image/jpeg';
  if (mime === 'image/jpg') mime = 'image/jpeg';
  return { data: raw, mime };
}

// ── v3.0.14: NightOps AI controls the app (add / edit / complete / delete cars, shift schedule) ──
const AI_QUESTION_RE = /(\?|？|\bqaysi\b|\bqanday\b|\bnima\b|\bnechta\b|\bqancha\b|\bqachon\b|\bhow\b|\bwhat\b|\bwhich\b|\bwhere\b|\bwhen\b|\bwhy\b|\bcan\s+you\b|\bko['’]?rsat|\btavsiya|\btaklif|\breport\b|\bsummary\b|\bhisobot\b|알려|뭐|어떻게|어디|언제|추천|정리|재정렬|요약|현황|보여)/i;
const AI_EDIT_INTENT_RE = /(o['’]?chir|delete|remove|tahrir|\bedit\b|\bupdate\b|bajarildi|bajarib|\bdone\b|complete|tugadi|ko['’]?chir|\bmove\b|\bchange\b|삭제|수정|완료|옮겨|빼|지워|바꿔|추가하지 말|취소)/i;

/** Strict car-list plausibility: a 4-digit plate AND a floor line ("5층"/B5) AND an UPPERCASE pillar (A12, B19…).
 *  Prose like "a 2 hour window" must never be mistaken for pillar A02. */
export function parsedPlausibleCars(message: string, building: BuildingMap | null): ParsedJob[] | null {
  const text = String(message || '').trim();
  if (!text || text.length > 6000) return null;
  if (!/\d{4}/.test(text)) return null;
  if (!/(\d+\s*층|지하\s*\d+\s*층|B[1-7]\b)/.test(text)) return null;
  if (!/[A-F]\d{1,2}(?![0-9])/.test(text)) return null;
  const res = parseDispatch(text, {
    floorAlias: building?.floor_alias, floorOrder: building?.floor_order,
    zones: building?.floors?.[0]?.zones?.map((z) => z.code),
  });
  const cars = res.jobs.filter((j) => j.pillar);
  if (!cars.length) return null;
  if (res.unresolved.length > 1) return null;
  // at least one car must carry a real 4-digit plate (the boss's list always has plate + pillar)
  if (!cars.some((j) => j.plate_key && /^\d{4}$/.test(j.plate_key))) return null;
  return cars;
}

/** Deterministically read a pasted boss car list (Korean dispatch text) from a chat message. */
export function detectCarListCars(message: string, building: BuildingMap | null): ParsedJob[] | null {
  const text = String(message || '').trim();
  if (!text) return null;
  if (AI_QUESTION_RE.test(text) || AI_EDIT_INTENT_RE.test(text)) return null;
  return parsedPlausibleCars(text, building);
}

interface AiJobTarget { job_id?: string | null; match?: { plate?: string | null; pillar?: string | null; floor?: string | null } }
type AiJobLike = Pick<Job, 'id' | 'floor_code' | 'pillar_code' | 'plate' | 'plate_key' | 'status' | 'route_order' | 'assigned_worker_id'>;

function resolveAiJob<T extends AiJobLike>(jobs: T[], act: AiJobTarget): T | null {
  if (act.job_id) {
    const byId = jobs.find((j) => j.id === act.job_id);
    if (byId) return byId;
  }
  const m = act.match || {};
  const pick = (pool: T[]) => {
    if (pool.length <= 1) return pool[0] || null;
    return [...pool].sort((a, b) => (Number(a.status === 'done') - Number(b.status === 'done')) || (a.route_order - b.route_order))[0];
  };
  const byFloor = m.floor ? jobs.filter((j) => j.floor_code === m.floor) : jobs;
  const byPlate = m.plate ? byFloor.filter((j) => (j.plate_key || (j.plate || '').replace(/[^0-9]/g, '')) === m.plate) : null;
  const byPillar = m.pillar ? byFloor.filter((j) => j.pillar_code === m.pillar) : null;
  let pool: T[] = byFloor;
  if (byPlate && byPillar) pool = byPlate.filter((j) => byPillar.includes(j));
  else if (byPlate) pool = byPlate;
  else if (byPillar) pool = byPillar;
  if (!pool.length && byPlate && byPillar) pool = byPillar.length ? byPillar : byPlate;
  if (!m.plate && !m.pillar) {
    if (m.floor) pool = byFloor;
    else return null; // never guess a random car when nothing identifies it
  }
  return pick(pool);
}

function aiJobLabel(j: { floor_code: string; pillar_code: string; plate?: string | null }): string {
  return `${j.floor_code} · ${j.pillar_code}${j.plate ? ` ${j.plate}` : ''}`.trim();
}
function aiMatchLabel(m?: { plate?: string | null; pillar?: string | null; floor?: string | null }): string {
  return [m?.floor, m?.pillar, m?.plate].filter(Boolean).join(' ') || '—';
}

interface AiExecResult { type: string; ok: boolean; reason?: string; [k: string]: any }

/** Execute the assistant's structured actions against D1 (tenant-scoped to the caller's session). */
async function executeAiActions(
  env: Env, sess: any, building: BuildingMap | null, actions: AiAction[], initialJobs: Job[], lang: Lang,
): Promise<{ results: AiExecResult[]; lines: string[]; changed: boolean }> {
  const ko = lang === 'ko';
  const results: AiExecResult[] = [];
  const lines: string[] = [];
  let jobs: Job[] = [...initialJobs];
  let changed = false;
  const reload = async (shiftId: string | null | undefined) => {
    const sh = shiftId ? await env.DB.prepare('SELECT id FROM shifts WHERE id = ? AND company_id = ? AND building_slug = ?').bind(shiftId, sess.company_id, sess.building_slug).first() : await latestShiftFor(env, sess.company_id, sess.building_slug);
    if (!sh) { jobs = []; return; }
    const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
      .bind(sh.id, sess.company_id, sess.building_slug).all();
    jobs = visibleJobsFor(((jr.results || []) as any[]).map(rowToJob), sess);
  };
  const canTouch = (job: Job) => sess.role === 'manager' || !!sess.demo || !job.assigned_worker_id || job.assigned_worker_id === sess.id;

  for (const act of actions) {
    try {
      if (act.type === 'add_cars') {
        if (!building) { results.push({ type: 'add_cars', ok: false, reason: 'no_building' }); continue; }
        const ensured = await ensureActiveShift(env, sess);
        const parsedCars: ParsedJob[] = act.cars.map((c, i) => ({
          temp_id: `ai${i}`, floor: c.floor || 'B1', pillar: c.pillar || '',
          plate: c.plate, plate_key: c.plate, model_text: c.model_text,
          tags: (c.tags || []) as TagKey[], note_original: c.note_original,
          confidence: 0.95, raw_line: '', needs_review: false,
        }));
        const res = await appendJobsToShift(env, sess, ensured.shift, building, parsedCars, {
          workerSessionId: null, workerName: null,
          rawText: parsedCars.map((c) => `${c.floor.replace('B', '')}층 ${c.pillar} ${c.plate || ''}`.trim()).join('\n'),
          notify: true,
        });
        jobs = visibleJobsFor(res.jobs, sess);
        if (res.added.length) changed = true;
        const done = jobs.filter((j) => j.status === 'done').length;
        const remaining = jobs.filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find').length;
        results.push({
          type: 'add_cars', ok: true, added_count: res.added.length, skipped: parsedCars.length - res.added.length,
          total: jobs.length, done, remaining, kept_done: res.keptDone,
          added: res.added.map((j) => ({ id: j.id, floor: j.floor_code, pillar: j.pillar_code, plate: j.plate })),
        });
        if (res.added.length) {
          lines.push(ko
            ? `✅ ${res.added.length}대 추가됨 — 총 ${jobs.length}대 (${done}대 완료 · ${remaining}대 남음): ${res.added.map(aiJobLabel).join(', ')}`
            : `✅ ${res.added.length} ta mashina qo'shildi — jami ${jobs.length} ta (${done} ta bajarildi · ${remaining} ta qoldi): ${res.added.map(aiJobLabel).join(', ')}`);
        } else {
          lines.push(ko ? `ℹ️ 새로 추가된 차량이 없습니다 (이미 목록에 있는 차량). 총 ${jobs.length}대` : `ℹ️ Yangi mashina qo'shilmadi (allaqachon ro'yxatda bor). Jami ${jobs.length} ta`);
        }
        continue;
      }
      if (act.type === 'update_job' || act.type === 'complete_job') {
        const job = resolveAiJob(jobs, act);
        if (!job) {
          results.push({ type: act.type, ok: false, reason: 'not_found', match: act.match || null });
          lines.push(ko ? `⚠️ 차량을 찾지 못했습니다: ${aiMatchLabel(act.match)}` : `⚠️ Mashina topilmadi: ${aiMatchLabel(act.match)}`);
          continue;
        }
        if (!canTouch(job)) {
          results.push({ type: 'update_job', ok: false, reason: 'forbidden', job_id: job.id });
          continue;
        }
        const patch: Record<string, any> = {};
        if (act.type === 'update_job') {
          if (act.patch.floor) patch.floor_code = act.patch.floor;
          if (act.patch.pillar) patch.pillar_code = act.patch.pillar;
          if ('plate' in act.patch) patch.plate = act.patch.plate;
          if ('model_text' in act.patch) patch.model_text = act.patch.model_text;
          if (act.patch.tags) patch.tags = act.patch.tags;
          if ('note_original' in act.patch) patch.note_original = act.patch.note_original;
          if (act.patch.status) patch.status = act.patch.status;
        } else {
          patch.status = 'done';
        }
        if (!Object.keys(patch).length) { results.push({ type: act.type, ok: false, reason: 'empty_patch' }); continue; }
        const before = aiJobLabel(job);
        await applyJobEvent(env, sess, { job_id: job.id, patch });
        await reload(job.shift_id);
        changed = true;
        const afterJob = jobs.find((j) => j.id === job.id);
        const label = afterJob ? aiJobLabel(afterJob) : before;
        results.push({
          type: act.type, ok: true, job_id: job.id, label,
          status: afterJob?.status || patch.status || job.status,
          changed_fields: Object.keys(patch),
        });
        if (act.type === 'complete_job') {
          lines.push(ko ? `✅ ${label} 완료 처리했습니다.` : `✅ ${label} bajarildi deb belgilandi.`);
        } else {
          lines.push(ko ? `✏️ ${label} 수정됨.` : `✏️ ${label} tahrirlandi.`);
        }
        continue;
      }
      if (act.type === 'delete_job') {
        const job = resolveAiJob(jobs, act);
        if (!job) {
          results.push({ type: 'delete_job', ok: false, reason: 'not_found', match: act.match || null });
          lines.push(ko ? `⚠️ 삭제할 차량을 찾지 못했습니다: ${aiMatchLabel(act.match)}` : `⚠️ O'chirish uchun mashina topilmadi: ${aiMatchLabel(act.match)}`);
          continue;
        }
        if (!canTouch(job)) { results.push({ type: 'delete_job', ok: false, reason: 'forbidden', job_id: job.id }); continue; }
        const label = aiJobLabel(job);
        const shiftId = job.shift_id;
        await applyJobDelete(env, sess, { job_id: job.id });
        await reload(shiftId);
        changed = true;
        results.push({ type: 'delete_job', ok: true, job_id: job.id, label, total: jobs.length });
        lines.push(ko ? `🗑 ${label} 삭제됨 — 총 ${jobs.length}대` : `🗑 ${label} o'chirildi — jami ${jobs.length} ta`);
        continue;
      }
      if (act.type === 'set_shift') {
        const ensured = await ensureActiveShift(env, sess);
        const sh = ensured.shift;
        const date = act.date || sh.date || opsShiftDateKST();
        const sets: string[] = [];
        const vals: any[] = [];
        const hhmmToTs = (d: string, hhmm: string) => Date.parse(`${d}T${hhmm}:00+09:00`);
        let starts = Number(sh.starts_at) || kstShiftWindow(date).starts_at;
        let ends = Number(sh.ends_at) || kstShiftWindow(date).ends_at;
        if (act.date && act.date !== sh.date) { sets.push('date = ?'); vals.push(act.date); }
        if (act.date && act.date !== sh.date && !act.starts_at && !act.ends_at) {
          const win = kstShiftWindow(act.date);
          const keepDur = Number(sh.ends_at) - Number(sh.starts_at) > 0 ? Number(sh.ends_at) - Number(sh.starts_at) : 6 * 3600_000;
          starts = win.starts_at; ends = win.starts_at + keepDur;
          sets.push('starts_at = ?', 'ends_at = ?'); vals.push(starts, ends);
        } else {
          if (act.starts_at) { const ts = hhmmToTs(date, act.starts_at); if (Number.isFinite(ts)) { starts = ts; sets.push('starts_at = ?'); vals.push(starts); } }
          if (act.ends_at) {
            let ts = hhmmToTs(date, act.ends_at);
            if (Number.isFinite(ts)) { if (ts <= starts) ts += 24 * 3600_000; ends = ts; sets.push('ends_at = ?'); vals.push(ends); }
          }
        }
        if (act.status) { sets.push('status = ?'); vals.push(act.status); }
        if (sets.length) {
          sets.push('updated_at = ?'); vals.push(nowMs());
          await env.DB.prepare(`UPDATE shifts SET ${sets.join(', ')} WHERE id = ? AND company_id = ? AND building_slug = ?`)
            .bind(...vals, sh.id, sess.company_id, sess.building_slug).run();
          changed = true;
        }
        const kstTime = (ts: number) => new Date(ts + 9 * 3600_000).toISOString().slice(11, 16);
        const finalStatus = act.status || sh.status;
        results.push({ type: 'set_shift', ok: sets.length > 0, date, starts_at: kstTime(starts), ends_at: kstTime(ends), status: finalStatus, shift_id: sh.id });
        if (sets.length) lines.push(ko ? `🕘 근무조 업데이트: ${date} ${kstTime(starts)}–${kstTime(ends)}${act.status ? ` · ${finalStatus}` : ''}` : `🕘 Smena yangilandi: ${date} ${kstTime(starts)}–${kstTime(ends)}${act.status ? ` · ${finalStatus}` : ''}`);
        continue;
      }
      if (act.type === 'reroute') {
        const applied = await applyReroute(env, sess, act.floor, act.pillar);
        if (applied.applied) changed = true;
        results.push({ type: 'reroute', ok: !!applied.applied, applied: !!applied.applied, moved: applied.moved || 0, reason: applied.reason || undefined, floor: act.floor, pillar: act.pillar });
        lines.push(applied.applied
          ? (ko ? `🧭 ${act.floor} · ${act.pillar}부터 ${applied.moved}대 동선 재정렬` : `🧭 ${act.floor} · ${act.pillar} dan ${applied.moved} ta qolgan marshrut qayta tartiblandi`)
          : (ko ? `⚠️ 재정렬할 대기 차량이 없습니다` : `⚠️ Qayta tartiblash uchun navbatdagi mashina yo'q`));
        continue;
      }
    } catch (e: any) {
      console.error('ai_action_failed', act?.type, e instanceof Error ? e.message : 'unknown');
      results.push({ type: (act as any)?.type || 'unknown', ok: false, reason: 'error' });
    }
  }
  return { results, lines, changed };
}

async function handleAiChat(env: Env, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const message = String(body.message || '').trim().slice(0, 800);
  const image = parseAiImage(body);
  if (!message && !image) return err('message or image required', 400, 'empty_message');
  const lang: Lang = body.lang === 'ko' ? 'ko' : 'uz';
  const role: 'worker' | 'manager' = body.role === 'manager' ? 'manager' : 'worker';
  const userKey = aiUserKey(sess);

  const companyRow = await env.DB.prepare('SELECT * FROM companies WHERE id = ?').bind(sess.company_id).first();
  const building = await getBuilding(env, sess.building_slug);
  const sr = await env.DB.prepare('SELECT id, name, role, last_seen_at FROM sessions WHERE company_id = ? AND building_slug = ? ORDER BY created_at ASC')
    .bind(sess.company_id, sess.building_slug).all();
  const sessionRows: any[] = sr.results || [];
  const nameById = new Map<string, string>(sessionRows.map((s: any) => [s.id, s.name || 'Crew']));

  const shiftRow = await latestShiftFor(env, sess.company_id, sess.building_slug);
  let jobs: Job[] = [];
  if (shiftRow) {
    const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? AND company_id = ? AND building_slug = ? ORDER BY route_order ASC')
      .bind(shiftRow.id, sess.company_id, sess.building_slug).all();
    jobs = visibleJobsFor((jr.results || []).map(rowToJob), sess);
  }
  const vr = await env.DB.prepare('SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? ORDER BY COALESCE(last_washed_at, updated_at, created_at) DESC LIMIT 200')
    .bind(sess.company_id, sess.building_slug).all();
  const vehicles: any[] = (vr.results || []).map(rowToVehicle);
  const msgs: any[] = await recentMessages(env, sess.company_id, shiftRow?.id || null, sess.id, 20, sess.building_slug, seesAllJobs(sess));
  const history30 = await history30For(env, sess);
  const now = nowMs();

  const aiJobs = jobs.map((j) => ({
    id: j.id, floor_code: j.floor_code, pillar_code: j.pillar_code, plate: j.plate, model: j.model_text,
    tags: j.tags, status: j.status,
    worker_name: j.assigned_name || (j.assigned_worker_id ? nameById.get(j.assigned_worker_id) || null : null),
    route_order: j.route_order, started_at: j.started_at ?? null, done_at: j.done_at ?? null, duration_sec: j.duration_sec ?? null,
    route_section: j.route_section ?? null, note: j.note_original ?? null,
  }));
  const current = aiJobs.find((j) => j.status === 'in_progress') || aiJobs.find((j) => j.status === 'queued') || null;

  let team: AiContext['team'] = null;
  if (role === 'manager') {
    team = sessionRows.map((s: any) => {
      const wr = workerRowFromJobs(s, jobs);
      const cur = jobs.find((j) => j.assigned_worker_id === s.id && j.status === 'in_progress');
      return {
        session_id: s.id, name: s.name || 'Crew', role: s.role, done: wr.done, total: wr.total,
        issues: wr.issues, cant_find: wr.cant_find, skipped: wr.skipped, avg_sec: wr.avg_sec,
        current: cur ? `${cur.floor_code} · ${cur.pillar_code} ${cur.plate || ''}`.trim() : null,
        online: s.last_seen_at ? now - s.last_seen_at < 5 * 60_000 : false,
      };
    });
  }

  const days = history30.days;
  const totalCars30 = days.reduce((a: number, d: any) => a + d.done, 0);
  const avg30vals = days.map((d: any) => d.avg_sec).filter(Boolean) as number[];
  const avg30 = avg30vals.length ? Math.round(avg30vals.reduce((a, b) => a + b, 0) / avg30vals.length) : null;
  const repeatCount = history30.rotation.filter((r: any) => r.weekly_repeat).length;
  const lastWeek = days.find((d: any) => {
    const diff = Math.round((new Date(`${todayKST()}T00:00:00Z`).getTime() - new Date(`${d.date}T00:00:00Z`).getTime()) / 86400_000);
    return diff >= 5 && diff <= 9;
  });
  const history_summary = [
    `Last 30 days: ${days.length} shifts, ${totalCars30} cars done, avg ${avg30 ? (avg30 / 60).toFixed(1) : '—'} min/car.`,
    lastWeek ? `Same weekday last week (${lastWeek.date}): ${lastWeek.done}/${lastWeek.total} cars, avg ${lastWeek.avg_sec ? (lastWeek.avg_sec / 60).toFixed(1) : '—'} min/car.` : '',
    `Weekly-rotation repeated plates: ${repeatCount}; top repeated: ${history30.rotation.filter((r: any) => r.weekly_repeat).slice(0, 6).map((r: any) => `${r.plate_key}(${r.model || '?'} ${r.typical_floor || r.last_floor} ${r.typical_pillar || r.last_pillar})`).join(', ') || 'none'}.`,
    history30.worker_totals.length ? `Worker 30d totals: ${history30.worker_totals.map((w: any) => `${w.name}: ${w.cars} cars / ${w.nights} nights, avg ${w.avg_sec ? (w.avg_sec / 60).toFixed(1) : '—'}m, issues ${w.issues}`).join('; ')}.` : '',
  ].filter(Boolean).join(' ');

  const informed = [...sessionRows].sort((a: any, b: any) => (b.last_seen_at || 0) - (a.last_seen_at || 0));
  void informed;
  const upcoming = upcomingHolidays(todayKST(), 1);
  const offToday = nightOffFor(todayKST());
  const holidays_note = offToday
    ? `Tonight (${offToday.night_off_date}) is OFF — ${offToday.name_ko} is ${offToday.date}.`
    : upcoming.length ? `Next Korean holiday: ${upcoming[0].date} ${upcoming[0].name_ko} → night off ${upcoming[0].night_off_date}.` : null;

  // Conversation thread (per user + company + building + role) — load history before saving this turn.
  let convId = String(body.conversation_id || '').trim().slice(0, 80);
  let convRow: any = null;
  if (convId) {
    convRow = await env.DB.prepare('SELECT * FROM ai_conversations WHERE id = ?1 AND user_key = ?2 AND company_id = ?3 AND building_slug = ?4 AND role = ?5')
      .bind(convId, userKey, sess.company_id, sess.building_slug, role).first().catch(() => null);
  }
  const nowConv = nowMs();
  if (!convRow) {
    convId = uid('aichat');
    await env.DB.prepare('INSERT INTO ai_conversations (id, user_key, company_id, building_slug, role, title, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(convId, userKey, sess.company_id, sess.building_slug, role, aiConversationTitle(message, !!image, lang), nowConv, nowConv)
      .run().catch(() => undefined);
  }
  let historyRows: Array<{ role: string; content: string }> = [];
  if (convRow) {
    const hr = await env.DB.prepare('SELECT role, content FROM ai_messages WHERE conversation_id = ?1 AND company_id = ?2 AND building_slug = ?3 ORDER BY created_at DESC LIMIT 12')
      .bind(convId, sess.company_id, sess.building_slug).all().catch(() => ({ results: [] as any[] }));
    historyRows = ((hr.results || []) as any[]).reverse().map((r: any) => ({ role: r.role === 'assistant' ? 'assistant' : 'user', content: String(r.content || '') }));
  }

  const ctx: AiContext = {
    role, name: sess.name || 'Crew', company: companyRow?.name_ko || companyRow?.name || '',
    building: building?.name_ko || building?.name || sess.building_slug,
    today: todayKST(), now, shift: shiftRow ? { id: shiftRow.id, date: shiftRow.date || todayKST(), status: shiftRow.status, starts_at: shiftRow.starts_at || 0 } : null,
    jobs: aiJobs, current_job: current,
    vehicles: vehicles.map((v) => ({ plate_key: v.plate_key, model: v.model || '', color: v.color || '', size_class: v.size_class || null, notes: v.notes || '', scratch_notes: v.scratch_notes || [], last_floor_code: v.last_floor_code, last_pillar_code: v.last_pillar_code, seen_count: v.seen_count || 0 })),
    messages: msgs.map((m) => ({ from_role: m.from_role, from_name: m.from_name, text: m.original_text, uz: m.translations?.uz, created_at: m.created_at })),
    team,
    history30: { days, worker_totals: history30.worker_totals, rotation: history30.rotation },
    history_summary, holidays_note,
  };

  // v3.0.14 — deterministic fast path: a pasted boss car list (Korean dispatch text) is appended to
  // today's shift immediately (no LLM latency, no provider failure). Questions/edits go to the model.
  const detectedCars = !image ? detectCarListCars(message, building) : null;
  let result: { reply: string; action: AiAction | null; actions?: AiAction[]; model: string; fallback?: boolean };
  let exec: { results: AiExecResult[]; lines: string[]; changed: boolean } = { results: [], lines: [], changed: false };
  if (detectedCars && detectedCars.length) {
    exec = await executeAiActions(env, sess, building, [{
      type: 'add_cars',
      cars: detectedCars.map((c) => ({ floor: c.floor, pillar: c.pillar, plate: c.plate, model_text: c.model_text, tags: c.tags as string[], note_original: c.note_original })),
    }], jobs, lang);
    const r0 = exec.results[0];
    const body = exec.lines.join('\n');
    const reply = r0?.ok && r0.added_count > 0
      ? (lang === 'ko'
        ? `배차 목록을 읽고 ${r0.added_count}대를 오늘 근무조에 추가했습니다.\n\n${body}`
        : `Boshliq ro'yxatini o'qib ${r0.added_count} ta mashinani bugungi smenaga qo'shdim.\n\n${body}`)
      : body;
    result = { reply, action: null, actions: [], model: 'nightops-parser', fallback: false };
  } else {
    // Deterministic cars found in a question-like message are still shown to the model as a hint (strict plausibility only).
    const hintList = !image && !detectedCars ? parsedPlausibleCars(message, building) : null;
    const hintCars = hintList ? hintList.map((c) => ({ floor: c.floor, pillar: c.pillar, plate: c.plate, tags: c.tags as string[], note_original: c.note_original })) : undefined;
    result = await runAiChat(env, ctx, message, lang, {
      image,
      history: historyRows.map((h) => ({ role: h.role === 'assistant' ? 'assistant' as const : 'user' as const, text: h.content })),
      detectedCars: hintCars,
    });
    const rawActions: AiAction[] = result.actions && result.actions.length ? result.actions : (result.action ? [result.action] : []);
    // v3.0.14 — grounding guard: the model may only add cars whose pillar (and plate) literally appear in the user's message.
    const groundedActions: AiAction[] = (image ? rawActions : filterGroundedAddCars(rawActions, message)).filter((a) => a.type !== 'save_car');
    if (groundedActions.length) {
      exec = await executeAiActions(env, sess, building, groundedActions, jobs, lang);
      if (exec.lines.length) {
        result = { ...result, reply: [result.reply, exec.lines.join('\n')].filter(Boolean).join('\n\n') };
      }
    }
  }

  let actionOut: any = null;
  const allActions: AiAction[] = result.actions && result.actions.length ? result.actions : (result.action ? [result.action] : []);
  const saveCar = allActions.find((a) => a.type === 'save_car');
  if (saveCar) actionOut = { ...saveCar, applied: false };
  const rr = exec.results.find((x) => x.type === 'reroute');
  if (rr) actionOut = { type: 'reroute', floor: rr.floor, pillar: rr.pillar, applied: !!rr.applied, moved: rr.moved || 0, reason: rr.reason || null };

  // Persist chat turns for continuity (scoped to user + company + building + role + conversation)
  const userContent = message || (lang === 'ko' ? '[사진]' : '[rasm]');
  try {
    await env.DB.prepare('INSERT INTO ai_messages (id, company_id, building_slug, session_id, role, content, created_at, conversation_id) VALUES (?,?,?,?,?,?,?,?)')
      .bind(uid('ai'), sess.company_id, sess.building_slug, sess.id, 'user', image ? `${userContent}${message ? '' : ''}` : userContent, now, convId).run();
    await env.DB.prepare('INSERT INTO ai_messages (id, company_id, building_slug, session_id, role, content, created_at, conversation_id) VALUES (?,?,?,?,?,?,?,?)')
      .bind(uid('ai'), sess.company_id, sess.building_slug, sess.id, 'assistant', result.reply.slice(0, 4000), nowMs(), convId).run();
    await env.DB.prepare('UPDATE ai_conversations SET updated_at = ?1 WHERE id = ?2').bind(nowMs(), convId).run();
  } catch { /* non-fatal */ }

  return json({
    ok: true, reply: result.reply, action: actionOut, model: result.model, fallback: !!result.fallback,
    actions: exec.results, changed: exec.changed,
    conversation_id: convId,
    has_image: !!image,
    context: { jobs: aiJobs.length, done: aiJobs.filter((j) => j.status === 'done').length, history_days: days.length, rotation_plates: history30.rotation.length },
    server_time: nowMs(),
  });
}

// ── v3.0.4: NightOps AI conversation history (per user + company + building + role) ──
async function handleAiConversations(env: Env, url: URL, sess: any): Promise<Response> {
  const role: 'worker' | 'manager' = url.searchParams.get('role') === 'manager' ? 'manager' : 'worker';
  const userKey = aiUserKey(sess);
  const r = await env.DB.prepare('SELECT id, title, role, created_at, updated_at FROM ai_conversations WHERE user_key = ?1 AND company_id = ?2 AND building_slug = ?3 AND role = ?4 ORDER BY updated_at DESC LIMIT 40')
    .bind(userKey, sess.company_id, sess.building_slug, role).all().catch(() => ({ results: [] as any[] }));
  const conversations = ((r.results || []) as any[]).map((c: any) => ({ id: c.id, title: c.title || '—', role: c.role, created_at: c.created_at, updated_at: c.updated_at }));
  return json({ ok: true, conversations });
}

async function handleAiConversationGet(env: Env, id: string, sess: any): Promise<Response> {
  const userKey = aiUserKey(sess);
  const conv = await env.DB.prepare('SELECT id, title, role, created_at, updated_at FROM ai_conversations WHERE id = ?1 AND user_key = ?2 AND company_id = ?3 AND building_slug = ?4')
    .bind(id, userKey, sess.company_id, sess.building_slug).first().catch(() => null);
  if (!conv) return err('conversation not found', 404, 'not_found');
  const r = await env.DB.prepare('SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = ?1 AND company_id = ?2 AND building_slug = ?3 ORDER BY created_at ASC LIMIT 200')
    .bind(id, sess.company_id, sess.building_slug).all().catch(() => ({ results: [] as any[] }));
  const messages = ((r.results || []) as any[]).map((m: any) => ({ id: m.id, role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || ''), created_at: m.created_at }));
  return json({ ok: true, conversation: { id: conv.id, title: conv.title || '—', role: conv.role, created_at: conv.created_at, updated_at: conv.updated_at }, messages });
}

/** v3.0.7 — delete one saved conversation (strictly scoped by user_key + company_id + building_slug + role; 404 otherwise). */
export async function handleAiConversationDelete(env: Env, url: URL, id: string, sess: any): Promise<Response> {
  const role: 'worker' | 'manager' = url.searchParams.get('role') === 'manager' ? 'manager' : 'worker';
  const userKey = aiUserKey(sess);
  const conv = await env.DB.prepare('SELECT id FROM ai_conversations WHERE id = ?1 AND user_key = ?2 AND company_id = ?3 AND building_slug = ?4 AND role = ?5')
    .bind(id, userKey, sess.company_id, sess.building_slug, role).first().catch(() => null);
  if (!conv) return err('conversation not found', 404, 'not_found');
  await env.DB.prepare('DELETE FROM ai_messages WHERE conversation_id = ?1 AND company_id = ?2 AND building_slug = ?3')
    .bind(id, sess.company_id, sess.building_slug).run().catch(() => undefined);
  await env.DB.prepare('DELETE FROM ai_conversations WHERE id = ?1 AND user_key = ?2 AND company_id = ?3 AND building_slug = ?4 AND role = ?5')
    .bind(id, userKey, sess.company_id, sess.building_slug, role).run().catch(() => undefined);
  return json({ ok: true, deleted: id });
}

/** v3.0.7 — Calendar sync: upcoming Korean holiday night-offs (+ this company/building's upcoming shifts when a token is supplied). */
async function handleCalendarIcs(env: Env, url: URL, sess: any): Promise<Response> {
  const lang: 'ko' | 'uz' = url.searchParams.get('lang') === 'ko' ? 'ko' : 'uz';
  const today = todayKST();
  const events = holidayEvents(today, lang, 12);
  let calName = lang === 'ko' ? 'NightOps 한국 공휴일 · 야간 휴무' : 'NightOps Koreya bayramlari · tungi dam';
  if (sess) {
    try {
      const sr = await env.DB.prepare('SELECT id, date, starts_at, ends_at FROM shifts WHERE company_id = ? AND building_slug = ? AND date >= ? ORDER BY date ASC LIMIT 30')
        .bind(sess.company_id, sess.building_slug, today).all();
      const building = await getBuilding(env, sess.building_slug);
      const companyRow: any = await env.DB.prepare('SELECT name, name_ko FROM companies WHERE id = ?').bind(sess.company_id).first();
      const names = {
        building: (lang === 'ko' ? building?.name_ko || building?.name : building?.name_ko || building?.name) || sess.building_slug,
        company: (lang === 'ko' ? companyRow?.name_ko || companyRow?.name : companyRow?.name || companyRow?.name_ko) || '',
      };
      for (const s of ((sr.results || []) as any[])) events.push(shiftEvent(s, lang, names));
      if (building?.name_ko || building?.name) calName += ` · ${(lang === 'ko' ? building.name_ko || building.name : building.name_ko || building.name)}`;
    } catch { /* holiday-only calendar still works if shift lookup fails */ }
  }
  const ics = buildCalendarIcs(events, { calName, now: new Date(nowMs()) });
  return new Response(ics, {
    status: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': `attachment; filename="nightops-calendar-${lang}.ics"`,
      'cache-control': 'no-store',
      ...cors(),
    },
  });
}

// ── v3: AI file / photo car-list extraction (workers + managers) ───────────
async function handleAiExtract(env: Env, request: Request, sess: any): Promise<Response> {
  // Workers can snap a photo of a car / scratch / paper note or upload a file too — tenant scope comes from the session.
  const form: any = await request.formData().catch(() => null);
  const file = form?.get?.('file') as any;
  if (!file || typeof file === 'string') return err('file required', 400, 'no_file');
  if ((file.size ?? 0) <= 0) return err('file required', 400, 'no_file');
  if ((file.size ?? 0) > MAX_UPLOAD_BYTES) return err('file too large (max 10 MB)', 413, 'too_large');
  const name = String(file.name || 'upload');
  const type = String(file.type || '').toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = (name.split('.').pop() || '').toLowerCase();
  // Strict validation: extension allowlist + MIME must match + image magic bytes must be a real image.
  const mimeCheck = EXTRACT_MIME_CHECK[ext];
  if (!mimeCheck) return err('unsupported file type (PNG, JPG, XLSX, CSV, PDF, TXT)', 415, 'unsupported_file_type');
  if (type && !mimeCheck(type)) return err('file type does not match its extension', 415, 'unsupported_file_type');
  if (['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif'].includes(ext) && !sniffImageMime(bytes)) {
    return err('unsupported image file', 415, 'unsupported_file_type');
  }
  const ko = String(form?.get?.('lang') || sess.lang) === 'ko';
  const td = new TextDecoder();
  let cars: ExtractedCar[] = [];
  let source = 'text';
  let preview = '';
  let message = '';
  let visionError = '';

  if (ext === 'xlsx' || type.includes('spreadsheetml')) {
    source = 'xlsx';
    try {
      const rows = await extractXlsxRows(bytes);
      preview = rows.slice(0, 6).map((r) => r.join(' | ')).join('\n');
      cars = parseCarsFromRows(rows);
      if (!cars.length) message = ko ? 'Excel에서 차량 목록을 찾지 못했습니다. 헤더에 층·기둥·번호가 있는지 확인해 주세요.' : "Excel'dan mashinalar topilmadi. Ustunlarda qavat·ustun·raqam borligini tekshiring.";
    } catch {
      message = ko ? 'Excel 파일을 열지 못했습니다. CSV나 텍스트로 다시 시도해 주세요.' : "Excel faylni ochib bo'lmadi. CSV yoki matn bilan urinib ko'ring.";
    }
  } else if (ext === 'csv' || type.includes('csv')) {
    source = 'csv';
    const text = td.decode(bytes);
    const r = parseCsvText(text);
    preview = r.rows.slice(0, 6).map((x) => x.join(' | ')).join('\n');
    cars = r.cars;
    if (!cars.length) message = ko ? 'CSV에서 차량 목록을 찾지 못했습니다.' : "CSV'dan mashinalar topilmadi.";
  } else if (ext === 'txt' || type.startsWith('text/')) {
    source = 'txt';
    const text = td.decode(bytes);
    preview = text.slice(0, 300);
    cars = parseCarsFromText(text);
    if (!cars.length && env.UPSTAGE_API_KEY) cars = (await upstageExtractCars(env, text, ko ? 'ko' : 'uz')) || [];
    if (!cars.length) message = ko ? '텍스트에서 차량 목록을 찾지 못했습니다.' : "Matndan mashinalar topilmadi.";
  } else if (ext === 'pdf' || type.includes('pdf')) {
    source = 'pdf';
    const text = extractPdfText(bytes);
    if (text) {
      preview = text.slice(0, 300);
      cars = parseCarsFromText(text);
      if (!cars.length && env.UPSTAGE_API_KEY) cars = (await upstageExtractCars(env, text, ko ? 'ko' : 'uz')) || [];
    }
    if (!cars.length) message = ko ? 'PDF에서 차량 목록을 읽지 못했습니다. 사진이나 CSV/Excel로 올려주세요.' : "PDF'dan mashinalar ro'yxatini o'qib bo'lmadi. Rasm yoki CSV/Excel yuklang.";
  } else if (type.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'heic'].includes(ext)) {
    source = 'image';
    const mime = type || (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'heic' || ext === 'heif' ? 'image/heic' : 'image/jpeg');
    if (env.GEMINI_API_KEY) {
      try {
        const g = await geminiExtractCars(env, bytes, mime, ko ? 'ko' : 'uz');
        if (g) {
          cars = g.cars;
          preview = (g.text || g.cars.map((c) => `${c.floor} ${c.pillar} ${c.plate || ''} ${c.model_text || ''}`.trim()).join('\n')).slice(0, 400);
        }
      } catch (e: any) {
        visionError = 'gemini:' + String(e?.message || e).slice(0, 120);
      }
    }
    if (!cars.length) {
      const vres = await visionTranscribe(env, bytes, mime, ko ? 'ko' : 'uz');
      const transcript = vres.text;
      visionError = vres.error || visionError;
      if (transcript) {
        if (!preview) preview = transcript.slice(0, 400);
        cars = parseCarsFromText(transcript);
        if (!cars.length) cars = parseCarsFromText(transcript.replace(/[,;|]/g, ' '));
      }
      if (!cars.length) {
        message = transcript
          ? (ko ? `사진에서 차량 형식을 찾지 못했습니다: ${transcript.slice(0, 140)}` : `Rasmda mashina formati topilmadi: ${transcript.slice(0, 140)}`)
          : (ko ? '사진에서 차량 목록을 읽지 못했습니다. 더 선명한 사진을 올려주세요.' : "Rasmdan ro'yxatni o'qib bo'lmadi. Aniqroq rasm yuklang.");
      }
    }
  } else {
    const text = td.decode(bytes);
    cars = parseCarsFromText(text);
    if (!cars.length) message = ko ? '지원하지 않는 형식입니다. PNG·JPG·XLSX·CSV·PDF·TXT를 올려주세요.' : "Qo'llab-quvvatlanmaydigan format. PNG·JPG·XLSX·CSV·PDF·TXT yuklang.";
  }

  // PIPA: never echo full plates back + de-duplicate identical floor·pillar·plate rows (guards vision hallucination loops)
  const seenKeys = new Set<string>();
  cars = cars.map((c) => ({ ...c, plate: c.plate ? c.plate.replace(/[^0-9]/g, '').slice(-4) : null }))
    .filter((c) => {
      const k = `${c.floor}|${c.pillar}|${c.plate || ''}`;
      if (seenKeys.has(k)) return false;
      seenKeys.add(k);
      return true;
    });
  if (source === 'image' && cars.length > 40) cars = cars.slice(0, 40);
  return json({ ok: true, source, cars, preview, message, vision_error: visionError || undefined, server_time: nowMs() });
}

// ── main fetch ────────────────────────────────────────────────────────────────
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return withSecurityHeaders(await handleRequest(request, env));
  },
};

async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });

  if (!path.startsWith('/api/')) {
    try { return await env.ASSETS.fetch(request); } catch { return new Response('Not found', { status: 404 }); }
  }

  try {
    if (path === '/api/health') return json({ ok: true, version: VERSION, name: 'NightOps', ts: nowMs() });
    if (path === '/api/catalog') return json({ companies: COMPANY_PRESETS, buildings: BUILDING_CATALOG }, 200, { 'cache-control': 'public, max-age=86400, stale-while-revalidate=604800' });
    // Public TTS audio (no session needed so <audio src> works straight from an iPhone tap).
    if (path === '/api/tts' && (request.method === 'GET' || request.method === 'HEAD' || request.method === 'POST')) {
      if (!(await rateLimitD1(env, `tts:${clientIp(request)}`, 120, 60_000))) return rateLimitedResp();
      return await handleTts(env, request, url);
    }

    /* rate limits on auth + signup endpoints (per IP, D1-shared across isolates) */
    if (['/api/auth/google', '/api/auth/kakao', '/api/auth/telegram-init', '/api/auth/link/start'].includes(path)) {
      if (!(await rateLimitD1(env, `auth:${clientIp(request)}`, 30, 60_000))) return rateLimitedResp();
    }
    if (['/api/auth/email/start', '/api/auth/email/verify', '/api/auth/link/email/start', '/api/auth/link/email/verify'].includes(path)) {
      if (!(await rateLimitD1(env, `emailauth:${clientIp(request)}`, 20, 60_000))) return rateLimitedResp();
    }
    if (['/api/auth/telegram-open', '/api/auth/telegram-open-link'].includes(path)) {
      if (!(await rateLimitD1(env, `tgauth:${clientIp(request)}`, 30, 60_000))) return rateLimitedResp();
    }
    if (path === '/api/auth/telegram-poll') {
      if (!(await rateLimitD1(env, `authpoll:${clientIp(request)}`, 180, 60_000))) return rateLimitedResp();
    }
    if ((path === '/api/onboard' || path === '/api/join') && request.method === 'POST') {
      if (!(await rateLimitD1(env, `signup:${clientIp(request)}`, 30, 60_000))) return rateLimitedResp();
    }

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

    // Calendar sync (.ics): holiday night-offs are public; a valid token adds that team's upcoming shifts.
    if (path === '/api/calendar.ics' && (request.method === 'GET' || request.method === 'HEAD')) {
      return await handleCalendarIcs(env, url, sess);
    }

    if (!sess) return err('unauthorized', 401, 'no_session');
    await touchSession(env, sess);

    if (path === '/api/state' && request.method === 'GET') return json(await buildState(env, sess, request, url));
    if (path === '/api/sync' && request.method === 'POST') {
      if (!(await rateLimitD1(env, `sync:${sess.id}`, 60, 60_000))) return rateLimitedResp();
      return await handleSync(env, request, sess);
    }
    if (path === '/api/translate' && request.method === 'POST') {
      if (!(await rateLimitD1(env, `translate:ip:${clientIp(request)}`, 120, 60_000))) return rateLimitedResp();
      if (!(await rateLimitD1(env, `translate:${sess.id}`, 30, 60_000))) return rateLimitedResp();
      if (!(await rateLimitD1(env, `translateday:${sess.id}`, 1500, 86_400_000))) return rateLimitedResp(300);
      return await handleTranslate(env, request);
    }
    if (path === '/api/live' && request.method === 'GET') return await handleLive(env, url, sess);
    if (path === '/api/team' && request.method === 'GET') return await handleTeam(env, sess);
    if (path === '/api/attendance' && request.method === 'POST') {
      if (!(await rateLimitD1(env, `attendance:${sess.id}`, 30, 60_000))) return rateLimitedResp();
      return await handleAttendance(env, request, sess);
    }
    if (path === '/api/team/settings' && request.method === 'POST') return await handleTeamSettings(env, request, sess);
    if (path === '/api/team/share-bonus' && request.method === 'POST') return await handleShareBonus(env, sess);
    if (path === '/api/ai/chat' && request.method === 'POST') {
      if (!(await rateLimitD1(env, `ai:ip:${clientIp(request)}`, 40, 60_000))) return rateLimitedResp();
      if (!(await rateLimitD1(env, `ai:${sess.id}`, 20, 60_000))) return rateLimitedResp();
      if (!(await rateLimitD1(env, `aiday:${sess.id}`, 300, 86_400_000))) return rateLimitedResp(300);
      return await handleAiChat(env, request, sess);
    }
    if (path === '/api/ai/conversations' && request.method === 'GET') return await handleAiConversations(env, url, sess);
    const aiConvMatch = path.match(/^\/api\/ai\/conversations\/([^/]+)$/);
    if (aiConvMatch && request.method === 'GET') return await handleAiConversationGet(env, aiConvMatch[1], sess);
    if (aiConvMatch && request.method === 'DELETE') return await handleAiConversationDelete(env, url, aiConvMatch[1], sess);
    if (path === '/api/ai/extract' && request.method === 'POST') {
      if (!(await rateLimitD1(env, `extract:ip:${clientIp(request)}`, 30, 60_000))) return rateLimitedResp();
      if (!(await rateLimitD1(env, `extract:${sess.id}`, 15, 60_000))) return rateLimitedResp();
      if (!(await rateLimitD1(env, `extractday:${sess.id}`, 100, 86_400_000))) return rateLimitedResp(300);
      return await handleAiExtract(env, request, sess);
    }
    const reportMatch = path.match(/^\/api\/reports\/(daily|weekly|monthly)\.(xlsx|hwpx|html|pdf)$/);
    if (reportMatch && request.method === 'GET') {
      if (!(await rateLimitD1(env, `report:${sess.id}`, 30, 60_000))) return rateLimitedResp();
      return await handleReport(env, reportMatch[1] as any, reportMatch[2], url, sess);
    }
    if (path === '/api/photos' && request.method === 'POST') {
      if (!(await rateLimitD1(env, `photos:ip:${clientIp(request)}`, 60, 60_000))) return rateLimitedResp();
      if (!(await rateLimitD1(env, `photos:${sess.id}`, 30, 60_000))) return rateLimitedResp();
      return await handlePhotoUpload(env, request, sess);
    }
    if (path === '/api/buildings' && request.method === 'GET') return await handleBuildingsGet(env, sess);
    if (path === '/api/buildings' && request.method === 'POST') return await handleBuildingCreate(env, request, sess);
    if (path === '/api/session/building' && request.method === 'POST') return await handleSessionBuilding(env, request, sess);
    if (path === '/api/invites/rotate' && request.method === 'POST') return await handleInviteRotate(env, sess);
    if (path === '/api/invites/manager' && request.method === 'POST') return await handleManagerInvite(env, sess);
    if (path === '/api/shift/close' && request.method === 'POST') {
      if (!(await rateLimitD1(env, `close:${sess.id}`, 20, 60_000))) return rateLimitedResp();
      return await handleShiftClose(env, request, sess);
    }
    if (path === '/api/messages' && request.method === 'GET') return await handleMessagesGet(env, url, sess);
    if (path === '/api/messages' && request.method === 'POST') {
      if (!(await rateLimitD1(env, `message:${sess.id}`, 30, 60_000))) return rateLimitedResp();
      return await handleMessagePost(env, request, sess);
    }
    if (path === '/api/telegram/link' && request.method === 'POST') return await handleTelegramLink(env, sess);
    if (path === '/api/telegram/sync-commands' && request.method === 'POST') {
      if (sess.role !== 'manager' && !sess.demo) return err('forbidden', 403);
      const a = await telegramApi(env, 'setMyCommands', { commands: tgCommands('uz') });
      const b = await telegramApi(env, 'setMyCommands', { commands: tgCommands('ko'), language_code: 'ko' });
      return json({ ok: Boolean(a?.ok) && Boolean(b?.ok), uz: Boolean(a?.ok), ko: Boolean(b?.ok), commands: tgCommands('uz').map((c) => c.command) });
    }

    const mergeMatch = path.match(/^\/api\/shifts\/([^/]+)\/merge$/);
    if (mergeMatch && request.method === 'POST') {
      if (!(await rateLimitD1(env, `merge:ip:${clientIp(request)}`, 60, 60_000))) return rateLimitedResp();
      if (!(await rateLimitD1(env, `merge:${sess.id}`, 20, 60_000))) return rateLimitedResp();
      return await handleShiftMerge(env, mergeMatch[1], request, sess);
    }

    const replyMatch = path.match(/^\/api\/jobs\/([^/]+)\/reply$/);
    if (replyMatch && request.method === 'POST') {
      if (!(await rateLimitD1(env, `reply:${sess.id}`, 60, 60_000))) return rateLimitedResp();
      return await handleJobReply(env, replyMatch[1], request, sess);
    }

    return err('not found', 404);
  } catch (e: any) {
    // Never leak stack traces, SQL errors or env values to clients (#10513).
    console.error('unhandled_error', e instanceof Error ? e.message : 'unknown');
    return err('internal error', 500, 'internal_error');
  }
}
