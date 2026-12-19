/* NightOps API Worker — Cloudflare Workers + D1 + R2 + Workers AI, serving the built PWA assets too. */
import { BUILDING_CATALOG, COMPANY_PRESETS, getCatalogBuilding, makeCustomBuilding } from '../../src/shared/catalog';
import { parseDispatch, SAMPLE_DISPATCH } from '../../src/shared/parser';
import { optimizeRoute } from '../../src/shared/route';
import { glossaryTranslate, TAG_DEFS } from '../../src/shared/glossary';
import type { BuildingMap, Job, Lang, ParsedJob, Shift, TagKey, Zone } from '../../src/shared/types';

interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  ASSETS: Fetcher;
  AI?: { run: (model: string, input: unknown) => Promise<any> };
  AI_MODEL?: string;
}

type D1Database = any;
type R2Bucket = any;
type Fetcher = any;

const VERSION = '1.0.0';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function cors(): Record<string, string> {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, x-np-token',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, OPTIONS',
  };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors() },
  });
}

function err(message: string, status = 400, code?: string): Response {
  return json({ error: message, code }, status);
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

// ── row mappers ───────────────────────────────────────────────────────────────
function rowToBuilding(r: any): BuildingMap {
  return {
    slug: r.slug,
    name: r.name,
    name_ko: r.name_ko ?? undefined,
    address: r.address ?? undefined,
    region: r.region ?? undefined,
    underground_levels: r.underground_levels ?? 'B1',
    total_spaces: r.total_spaces ?? 0,
    area_residential: r.area_residential ?? undefined,
    area_commercial: r.area_commercial ?? undefined,
    source: r.source === 'custom' ? 'custom' : 'catalog',
    is_catalog: !!r.is_catalog,
    floors: JSON.parse(r.floors_json || '[]'),
    floor_alias: r.floor_alias_json ? JSON.parse(r.floor_alias_json) : undefined,
    floor_order: r.floor_order_json ? JSON.parse(r.floor_order_json) : undefined,
    wash_window: r.wash_window ?? undefined,
    access_notes: r.access_notes ?? undefined,
  };
}

function rowToJob(r: any): Job {
  return {
    id: r.id, shift_id: r.shift_id, company_id: r.company_id, building_id: r.building_slug,
    floor_code: r.floor_code || '', pillar_code: r.pillar_code || '', plate: r.plate ?? null,
    plate_key: r.plate_key ?? null, model_text: r.model_text ?? null,
    tags: JSON.parse(r.tags_json || '[]') as TagKey[],
    note_original: r.note_original ?? null,
    note_translated: JSON.parse(r.note_translated_json || '{}'),
    assigned_worker_id: r.assigned_worker_id ?? null, assigned_name: r.assigned_name ?? null,
    route_order: r.route_order ?? 0, route_section: r.route_section ?? undefined,
    walk_seconds_est: r.walk_seconds_est ?? undefined, status: r.status || 'queued',
    source: r.source || 'dispatch_parse', raw_line: r.raw_line ?? null,
    needs_review: !!r.needs_review, confidence: r.confidence ?? undefined,
    started_at: r.started_at ?? null, done_at: r.done_at ?? null, duration_sec: r.duration_sec ?? null,
    skip_reason: r.skip_reason ?? null, issue_note: r.issue_note ?? null, manager_reply: r.manager_reply ?? null,
    photo_count: r.photo_count ?? 0, client_uuid: r.client_uuid ?? undefined,
    created_at: r.created_at ?? undefined, updated_at: r.updated_at ?? undefined,
  };
}

function rowToVehicle(r: any) {
  return {
    id: r.id, company_id: r.company_id, building_id: r.building_slug, plate_key: r.plate_key,
    plate_display: r.plate_display || r.plate_key, model: r.model || '', color: r.color || '',
    size_class: r.size_class || undefined, notes: r.notes || '',
    scratch_notes: JSON.parse(r.scratch_notes_json || '[]'),
    last_floor_code: r.last_floor_code ?? null, last_pillar_code: r.last_pillar_code ?? null,
    last_washed_at: r.last_washed_at ?? null, seen_count: r.seen_count ?? 0,
    created_at: r.created_at ?? undefined, updated_at: r.updated_at ?? undefined,
  };
}

function rowToShift(r: any): Shift {
  return {
    id: r.id, company_id: r.company_id, building_id: r.building_slug, date: r.date,
    starts_at: r.starts_at, ends_at: r.ends_at, status: r.status,
    raw_dispatch_text: r.raw_dispatch_text ?? null,
    floor_order: r.floor_order_json ? JSON.parse(r.floor_order_json) : undefined,
    created_at: r.created_at,
  };
}

// ── domain helpers ────────────────────────────────────────────────────────────
async function ensureBuilding(env: Env, slugOrName: { slug?: string; name?: string; levels?: number }): Promise<BuildingMap> {
  if (slugOrName.slug) {
    const existing = await env.DB.prepare('SELECT * FROM buildings WHERE slug = ?').bind(slugOrName.slug).first();
    if (existing) return rowToBuilding(existing);
    const cat = getCatalogBuilding(slugOrName.slug);
    if (cat) {
      await insertBuilding(env, cat, null);
      return cat;
    }
  }
  const name = (slugOrName.name || 'Custom Building').trim().slice(0, 80);
  const levels = Math.min(7, Math.max(1, Number(slugOrName.levels) || 3));
  const slug = `custom-${uid('')}`.slice(0, 24);
  const b = makeCustomBuilding(name, levels, slug);
  await insertBuilding(env, b, null);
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
  // fallback fully random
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

async function buildState(env: Env, sess: any, request?: Request, url?: URL) {
  const companyRow = await env.DB.prepare('SELECT * FROM companies WHERE id = ?').bind(sess.company_id).first();
  const building = await getBuilding(env, sess.building_slug);
  const cbRows = await env.DB.prepare(
    `SELECT b.* FROM company_buildings cb JOIN buildings b ON b.slug = cb.building_slug WHERE cb.company_id = ? ORDER BY cb.created_at ASC`,
  ).bind(sess.company_id).all();
  let buildings = (cbRows.results || []).map(rowToBuilding);
  if (building && !buildings.some((b: BuildingMap) => b.slug === building.slug)) buildings = [building, ...buildings];

  const shiftRow = await env.DB.prepare(
    'SELECT * FROM shifts WHERE company_id = ? AND building_slug = ? ORDER BY created_at DESC LIMIT 1',
  ).bind(sess.company_id, sess.building_slug).first();
  let shift: Shift | null = shiftRow ? rowToShift(shiftRow) : null;
  let jobs: Job[] = [];
  if (shiftRow) {
    const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? ORDER BY route_order ASC, created_at ASC').bind(shiftRow.id).all();
    jobs = (jr.results || []).map(rowToJob);
  }
  const vr = await env.DB.prepare(
    'SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? ORDER BY COALESCE(last_washed_at, updated_at, created_at) DESC LIMIT 500',
  ).bind(sess.company_id, sess.building_slug).all();
  const vehicles = (vr.results || []).map(rowToVehicle);

  let photos: any[] = [];
  if (shift) {
    const pr = await env.DB.prepare('SELECT * FROM job_photos WHERE company_id = ? AND shift_id = ? ORDER BY uploaded_at DESC LIMIT 300')
      .bind(sess.company_id, shift.id).all();
    photos = (pr.results || []).map((p: any) => ({
      id: p.id, job_id: p.job_id, shift_id: p.shift_id, kind: p.kind, taken_at: p.taken_at,
      uploaded_at: p.uploaded_at, client_uuid: p.client_uuid,
    }));
  }
  const invite = await activeInviteCode(env, sess.company_id, sess.building_slug);
  return {
    session: {
      id: sess.id, token: sess.token, company_id: sess.company_id,
      company_name: companyRow?.name ?? '', company_name_ko: companyRow?.name_ko ?? '',
      building_id: building?.slug ?? sess.building_slug, building_slug: sess.building_slug,
      role: sess.role, name: sess.name, lang: sess.lang, invite_code: invite, demo: !!sess.demo,
      created_at: sess.created_at,
    },
    company: companyRow ? { id: companyRow.id, name: companyRow.name, name_ko: companyRow.name_ko } : null,
    building, buildings, shift, jobs, vehicles, photos,
    server_time: nowMs(),
  };
}

// ── onboarding ────────────────────────────────────────────────────────────────
async function handleOnboard(env: Env, request: Request): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const role = body.role === 'manager' ? 'manager' : 'worker';
  const name = String(body.name || 'Crew').trim().slice(0, 40) || 'Crew';
  const lang: Lang = ['ko', 'uz', 'en', 'ru'].includes(body.lang) ? body.lang : 'en';
  const demo = !!body.demo;

  if (demo) return handleDemoOnboard(env, role, name, lang);

  const companyName = String(body.company?.name || '').trim().slice(0, 60);
  const presetKey = String(body.company?.presetKey || '').trim();
  const preset = COMPANY_PRESETS.find((c) => c.key === presetKey);
  const coId = uid('co');
  const coName = companyName || preset?.name || 'My Wash Crew';
  const coNameKo = preset && !companyName ? preset.name_ko : coName;
  await env.DB.prepare('INSERT INTO companies (id, name, name_ko, preset_key, is_preset, plan, settings_json, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(coId, preset && !companyName ? preset.name : coName, coNameKo, presetKey || null, preset ? 1 : 0, 'pilot', '{}', nowMs()).run();

  const building = await ensureBuilding(env, body.building || {});
  await linkCompanyBuilding(env, coId, building.slug);
  await generateInviteCode(env, coId, building.slug, 'worker', building.slug.split('-').map((s) => s[0]).join('') || 'NOP');

  const sessId = uid('se');
  const token = uid('tk') + uid('');
  await env.DB.prepare('INSERT INTO sessions (id, token, company_id, building_slug, role, name, lang, demo, last_seen_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(sessId, token, coId, building.slug, role, name, lang, 0, nowMs(), nowMs()).run();
  const sess = await env.DB.prepare('SELECT * FROM sessions WHERE id = ?').bind(sessId).first();
  return json(await buildState(env, sess));
}

async function handleDemoOnboard(env: Env, role: string, name: string, lang: Lang): Promise<Response> {
  const coId = uid('co_demo');
  const building = await ensureBuilding(env, { slug: 'haeundae-zenith' });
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

  // demo shift from the real Zenith sample dispatch
  const parsed = parseDispatch(SAMPLE_DISPATCH, {
    floorAlias: building.floor_alias, floorOrder: building.floor_order,
    zones: building.floors[0]?.zones.map((z) => z.code),
  });
  const shiftId = uid('sh');
  const now = nowMs();
  const startsAt = now - 35 * 60 * 1000;
  const endsAt = startsAt + 6 * 3600 * 1000;
  await env.DB.prepare('INSERT INTO shifts (id, company_id, building_slug, date, starts_at, ends_at, status, raw_dispatch_text, floor_order_json, shift_message, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(shiftId, coId, building.slug, todayKST(), startsAt, endsAt, 'dispatched', SAMPLE_DISPATCH, JSON.stringify(building.floor_order), '', now, now).run();
  await insertParsedJobs(env, coId, building, sess, shiftId, parsed.jobs, 'demo', { applyRoute: true });

  // seed Car Memory for demo (4483 → BMW 5 · Black as in the brief)
  const demoVehicles = [
    { key: '4483', display: '4483', model: 'BMW 5', color: 'Black', notes: 'Near elevator · small scratch on rear bumper', scratch: ['2026-12-10 rear bumper scratch'] },
    { key: '587000', display: '58로 7000', model: 'Grandeur', color: 'White', notes: 'Near ramp entrance', scratch: [] },
    { key: '3824', display: '3824', model: 'K5', color: 'Grey', notes: 'Next to pillar · tight space', scratch: [] },
  ];
  for (const v of demoVehicles) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO vehicles (id, company_id, building_slug, plate_key, plate_display, model, color, notes, scratch_notes_json, last_floor_code, last_pillar_code, last_washed_at, seen_count, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(uid('vh'), coId, building.slug, v.key, v.display, v.model, v.color, v.notes, JSON.stringify(v.scratch), 'B5', 'A04', now - 3 * 86400000, 4, now, now).run();
  }
  return json(await buildState(env, sess));
}

async function insertParsedJobs(
  env: Env, companyId: string, building: BuildingMap, sess: any, shiftId: string,
  parsed: ParsedJob[], source: string, opts: { applyRoute?: boolean } = {},
) {
  const now = nowMs();
  let jobs: Job[] = parsed.map((p, idx) => ({
    id: uid('jb'), shift_id: shiftId, company_id: companyId, building_id: building.slug,
    floor_code: p.floor, pillar_code: p.pillar, plate: p.plate, plate_key: p.plate_key,
    model_text: p.model_text, tags: p.tags, note_original: p.note_original,
    route_order: idx + 1, status: 'queued', source: source as any, raw_line: p.raw_line,
    needs_review: p.needs_review, confidence: p.confidence,
    assigned_worker_id: sess?.id ?? null, assigned_name: sess?.name ?? null,
    client_uuid: uid('cu'), created_at: now, updated_at: now,
  }));
  if (opts.applyRoute) {
    const zonesByFloor: Record<string, Zone[]> = {};
    for (const f of building.floors) zonesByFloor[f.code] = f.zones;
    const res = optimizeRoute({
      jobs, floorOrder: building.floor_order ?? building.floors.map((f) => f.code).reverse(),
      zonesByFloor, serpentine: true,
      workerStart: null, startFromMyFloor: false,
    });
    const byId = new Map(res.ordered.map((o) => [o.job.id, o]));
    jobs = jobs.map((j) => {
      const r = byId.get(j.id);
      return r ? { ...j, route_order: r.route_order, route_section: r.route_section, walk_seconds_est: r.walk_seconds_est } : j;
    }).sort((a, b) => a.route_order - b.route_order);
  }
  for (const j of jobs) await upsertJobFull(env, j);
  return jobs;
}

async function upsertJobFull(env: Env, j: Job) {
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
       updated_at=excluded.updated_at`,
  ).bind(
    j.id, j.shift_id, j.company_id ?? '', j.building_id ?? '', j.floor_code, j.pillar_code, j.plate ?? null,
    j.plate_key ?? null, j.model_text ?? null, JSON.stringify(j.tags || []), j.note_original ?? null,
    JSON.stringify(j.note_translated || {}), j.assigned_worker_id ?? null, j.assigned_name ?? null,
    j.route_order, j.route_section ?? null, j.walk_seconds_est ?? 0, j.status || 'queued', j.source || 'dispatch_parse',
    j.raw_line ?? null, j.needs_review ? 1 : 0, j.confidence ?? null, j.started_at ?? null, j.done_at ?? null,
    j.duration_sec ?? null, j.skip_reason ?? null, j.issue_note ?? null, j.manager_reply ?? null,
    j.photo_count ?? 0, j.client_uuid ?? uid('cu'), j.created_at ?? nowMs(), j.updated_at ?? nowMs(),
  ).run();
}

async function handleJoin(env: Env, request: Request): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const code = String(body.code || '').trim().toUpperCase();
  const name = String(body.name || 'Crew').trim().slice(0, 40) || 'Crew';
  const lang: Lang = ['ko', 'uz', 'en', 'ru'].includes(body.lang) ? body.lang : 'en';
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
    } catch (e) {
      // record failed op separately so one bad op does not block the rest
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
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ? AND company_id = ?').bind(jobId, sess.company_id).first();
  if (!job) return;
  const patch = payload.patch || {};
  const sets: string[] = [];
  const vals: any[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!JOB_PATCH_FIELDS.has(k)) continue;
    sets.push(`${k} = ?`);
    vals.push(v === undefined ? null : v);
  }
  if (sets.length) {
    sets.push('updated_at = ?');
    vals.push(nowMs());
    await env.DB.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, jobId).run();
  }
  if (patch.status === 'done') {
    await enrichVehicle(env, job, patch.done_at ?? nowMs());
  }
  const msg = payload.message;
  if (msg?.original_text) {
    await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('ms'), job.shift_id, sess.company_id, job.building_slug, jobId, sess.role, sess.name,
        String(msg.original_text).slice(0, 500), msg.original_lang || 'ko', '{}', msg.kind || 'chat', nowMs()).run();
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
  const buildingSlug = sh.building_id || sess.building_slug;
  const existingShift = await env.DB.prepare('SELECT * FROM shifts WHERE id = ?').bind(sh.id).first();
  if (existingShift) {
    await env.DB.prepare('UPDATE shifts SET status = ?, shift_message = COALESCE(?, shift_message), raw_dispatch_text = COALESCE(?, raw_dispatch_text), updated_at = ? WHERE id = ?')
      .bind(sh.status ?? existingShift.status, payload.shift_message || null, sh.raw_dispatch_text ?? null, nowMs(), sh.id).run();
  } else {
    await env.DB.prepare('INSERT INTO shifts (id, company_id, building_slug, date, starts_at, ends_at, status, raw_dispatch_text, floor_order_json, shift_message, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(sh.id, companyId, buildingSlug, sh.date || todayKST(), sh.starts_at ?? Date.now(), sh.ends_at ?? (Date.now() + 6 * 3600000),
        sh.status || 'dispatched', sh.raw_dispatch_text ?? null, JSON.stringify(sh.floor_order || []), payload.shift_message || '', nowMs(), nowMs()).run();
  }
  const jobs: Job[] = Array.isArray(payload.jobs) ? payload.jobs : [];
  for (const j of jobs) {
    j.company_id = companyId;
    j.building_id = buildingSlug;
    j.shift_id = sh.id;
    await upsertJobFull(env, j);
  }
}

async function applyJobUpsert(env: Env, sess: any, payload: any) {
  const j = payload.job;
  if (!j?.id || j.company_id !== sess.company_id) return;
  await upsertJobFull(env, j);
}

async function applyVehicleSave(env: Env, sess: any, payload: any) {
  const v = payload.vehicle;
  if (!v?.plate_key) return;
  const existing = await env.DB.prepare('SELECT * FROM vehicles WHERE company_id = ? AND building_slug = ? AND plate_key = ?')
    .bind(sess.company_id, sess.building_slug, v.plate_key).first();
  if (existing) {
    await env.DB.prepare('UPDATE vehicles SET plate_display = ?, model = ?, color = ?, notes = ?, scratch_notes_json = ?, updated_at = ? WHERE id = ?')
      .bind(v.plate_display || existing.plate_display, v.model ?? existing.model, v.color ?? existing.color,
        v.notes ?? existing.notes, JSON.stringify(v.scratch_notes ?? JSON.parse(existing.scratch_notes_json || '[]')), nowMs(), existing.id).run();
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
  const v = await env.DB.prepare('SELECT * FROM vehicles WHERE id = ? AND company_id = ?').bind(vehicle_id, sess.company_id).first();
  if (!v) return;
  await env.DB.prepare('INSERT INTO vehicle_notes (id, vehicle_id, company_id, building_slug, kind, text, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(uid('vn'), vehicle_id, sess.company_id, sess.building_slug, kind, String(text).slice(0, 500), created_at).run();
  if (kind === 'scratch') {
    const arr = JSON.parse(v.scratch_notes_json || '[]');
    arr.push(`${new Date(created_at).toISOString().slice(0, 10)} ${text}`);
    await env.DB.prepare('UPDATE vehicles SET scratch_notes_json = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(arr), nowMs(), vehicle_id).run();
  } else {
    const notes = v.notes ? `${v.notes} · ${text}` : String(text);
    await env.DB.prepare('UPDATE vehicles SET notes = ?, updated_at = ? WHERE id = ?').bind(notes.slice(0, 1000), nowMs(), vehicle_id).run();
  }
}

async function applyMessage(env: Env, sess: any, payload: any) {
  if (!payload?.original_text) return;
  await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uid('ms'), payload.shift_id ?? null, sess.company_id, sess.building_slug, payload.job_id ?? null,
      sess.role, sess.name, String(payload.original_text).slice(0, 500), payload.original_lang || 'ko', '{}', payload.kind || 'chat', nowMs()).run();
}

async function applyPhotoMeta(env: Env, sess: any, payload: any) {
  if (!payload?.id) return;
  await env.DB.prepare('INSERT OR IGNORE INTO job_photos (id, job_id, shift_id, company_id, building_slug, kind, r2_key, content_type, bytes, taken_at, uploaded_at, client_uuid, uploaded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(payload.id, payload.job_id, payload.shift_id ?? null, sess.company_id, sess.building_slug, payload.kind || 'before',
      payload.r2_key || null, payload.content_type || null, payload.bytes || 0, payload.taken_at || nowMs(), nowMs(), payload.client_uuid || null, sess.id).run();
}

async function applyCalibration(env: Env, sess: any, payload: any) {
  if (sess.role !== 'manager' && !sess.demo) return;
  const slug = payload.building_slug || sess.building_slug;
  const floorCode = payload.floor_code;
  const zones: Zone[] = Array.isArray(payload.zones) ? payload.zones : [];
  if (!floorCode) return;
  const b = await env.DB.prepare('SELECT * FROM buildings WHERE slug = ?').bind(slug).first();
  if (!b) return;
  const floors = JSON.parse(b.floors_json || '[]');
  const next = floors.map((f: any) => (f.code === floorCode ? { ...f, zones } : f));
  await env.DB.prepare('UPDATE buildings SET floors_json = ? WHERE slug = ?').bind(JSON.stringify(next), slug).run();
}

// ── translation: glossary → D1 cache → Workers AI ─────────────────────────────
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const LANG_PROMPT: Record<string, string> = { uz: 'Uzbek (Latin script)', en: 'English', ru: 'Russian' };

async function translateOne(env: Env, text: string, target: Lang): Promise<{ text: string; engine: string; covered: boolean }> {
  if (target === 'ko') return { text, engine: 'source', covered: true };
  const clean = text.trim();
  if (!clean) return { text: '', engine: 'source', covered: true };
  // layer 1: glossary full
  const g = glossaryTranslate(clean, target);
  if (g.covered) return { text: g.text, engine: 'glossary', covered: true };
  // layer 1b: split by middle dot and translate segments
  if (clean.includes('·')) {
    const segs = clean.split('·').map((s) => s.trim()).filter(Boolean);
    const tr = segs.map((s) => glossaryTranslate(s, target));
    if (tr.every((x) => x.covered) && tr.some((x) => x.text !== segs[tr.indexOf(x)])) {
      return { text: tr.map((x) => x.text).join(' · '), engine: 'glossary', covered: true };
    }
  }
  // layer 2: D1 cache
  const hash = await sha256Hex(`${clean}|${target}|v1`);
  const cached = await env.DB.prepare('SELECT target_text, engine FROM translations_cache WHERE source_hash = ? AND target_lang = ?').bind(hash, target).first();
  if (cached?.target_text) return { text: cached.target_text, engine: cached.engine || 'cache', covered: true };
  // layer 3: Workers AI
  if (env.AI) {
    try {
      const model = env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
      const sys = `You translate Korean car-wash field notes into ${LANG_PROMPT[target] || 'English'}. Keep plate numbers, pillar codes (A04, F69), floor codes (B5), model names and numbers exactly as written. Glossary: 기스주의=scratch caution, 왁스/wax=wax wash, 전체유리=all glass, 하단=lower body, 휠=wheel, 스티커=sticker, 실내=interior, 트렁크=trunk, 매트=mats. Reply with ONLY the translation, no quotes, no explanation.`;
      const out = await env.AI.run(model, {
        messages: [{ role: 'system', content: sys }, { role: 'user', content: clean }],
        max_tokens: 160, temperature: 0.1,
      });
      let translated = typeof out?.response === 'string' ? out.response.trim() : (out?.response?.content ?? '').trim();
      translated = translated.replace(/^["'`]+|["'`]+$/g, '').trim();
      if (translated && translated.length < 600) {
        // regex guard: codes/plate tokens must survive untouched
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
  // fallback: partial glossary, flagged not covered
  const partial = glossaryTranslate(clean, target);
  return { text: partial.covered ? partial.text : clean, engine: 'fallback', covered: false };
}

async function handleTranslate(env: Env, request: Request): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const texts: string[] = Array.isArray(body.texts) ? body.texts.slice(0, 40).map((t: any) => String(t ?? '')) : [];
  const target: Lang = ['ko', 'uz', 'en', 'ru'].includes(body.target) ? body.target : 'en';
  const translations = [];
  for (const text of texts) translations.push({ source: text, ...(await translateOne(env, text, target)) });
  return json({ translations, target });
}

// ── live / team ───────────────────────────────────────────────────────────────
async function handleLive(env: Env, url: URL, sess: any): Promise<Response> {
  const shiftId = url.searchParams.get('shift_id');
  let shiftRow: any;
  if (shiftId) shiftRow = await env.DB.prepare('SELECT * FROM shifts WHERE id = ? AND company_id = ?').bind(shiftId, sess.company_id).first();
  else shiftRow = await env.DB.prepare('SELECT * FROM shifts WHERE company_id = ? AND building_slug = ? ORDER BY created_at DESC LIMIT 1').bind(sess.company_id, sess.building_slug).first();
  if (!shiftRow) return json({ shift: null, jobs: [], workers: [], alerts: [], fetched_at: nowMs() });
  const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? ORDER BY route_order ASC').bind(shiftRow.id).all();
  const jobs: Job[] = (jr.results || []).map(rowToJob);
  const sr = await env.DB.prepare('SELECT id, name, role, lang, last_seen_at, demo FROM sessions WHERE company_id = ? AND building_slug = ? ORDER BY created_at ASC')
    .bind(sess.company_id, sess.building_slug).all();
  const now = nowMs();
  const workers = (sr.results || []).map((s: any) => {
    const mine = jobs.filter((j) => j.assigned_worker_id === s.id);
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
      current_job: current,
    };
  });
  const alerts = jobs.filter((j) => j.status === 'cant_find' || j.status === 'issue');
  return json({ shift: rowToShift(shiftRow), jobs, workers, alerts, fetched_at: now });
}

async function handleTeam(env: Env, sess: any): Promise<Response> {
  const sr = await env.DB.prepare('SELECT id, name, role, lang, last_seen_at, created_at, demo FROM sessions WHERE company_id = ? AND building_slug = ? ORDER BY created_at ASC')
    .bind(sess.company_id, sess.building_slug).all();
  const shiftRow = await env.DB.prepare('SELECT * FROM shifts WHERE company_id = ? AND building_slug = ? ORDER BY created_at DESC LIMIT 1')
    .bind(sess.company_id, sess.building_slug).first();
  let jobs: Job[] = [];
  if (shiftRow) {
    const jr = await env.DB.prepare('SELECT * FROM jobs WHERE shift_id = ? ORDER BY route_order ASC').bind(shiftRow.id).all();
    jobs = (jr.results || []).map(rowToJob);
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
  const shiftId = String(form.get('shift_id') || '') || null;
  const kind = String(form.get('kind') || 'before');
  const takenAt = Number(form.get('taken_at') || nowMs());
  const clientUuid = String(form.get('client_uuid') || uid('ph'));
  const existing = await env.DB.prepare('SELECT * FROM job_photos WHERE client_uuid = ?').bind(clientUuid).first();
  if (existing) {
    return json({ photo: { id: existing.id, job_id: existing.job_id, kind: existing.kind, taken_at: existing.taken_at, uploaded_at: existing.uploaded_at, client_uuid: existing.client_uuid } });
  }
  const job = await env.DB.prepare('SELECT id, shift_id FROM jobs WHERE id = ? AND company_id = ?').bind(jobId, sess.company_id).first();
  if (!job) return err('job not found', 404);
  const ct = file.type || 'image/jpeg';
  const ext = ct.includes('png') ? 'png' : ct.includes('webp') ? 'webp' : 'jpg';
  const id = uid('ph');
  const r2Key = `np/${sess.company_id}/${sess.building_slug}/${job.shift_id}/${jobId}/${id}.${ext}`;
  const bytes = await file.arrayBuffer();
  await env.PHOTOS.put(r2Key, bytes, { httpMetadata: { contentType: ct } });
  await env.DB.prepare('INSERT INTO job_photos (id, job_id, shift_id, company_id, building_slug, kind, r2_key, content_type, bytes, taken_at, uploaded_at, client_uuid, uploaded_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, jobId, shiftId || job.shift_id, sess.company_id, sess.building_slug, kind, r2Key, ct, size, takenAt, nowMs(), clientUuid, sess.id).run();
  await env.DB.prepare('UPDATE jobs SET photo_count = COALESCE(photo_count, 0) + 1 WHERE id = ?').bind(jobId).run();
  return json({ photo: { id, job_id: jobId, shift_id: shiftId || job.shift_id, kind, taken_at: takenAt, uploaded_at: nowMs(), client_uuid: clientUuid } });
}

async function handlePhotoFile(env: Env, photoId: string, url: URL): Promise<Response> {
  const token = url.searchParams.get('token');
  if (!token) return err('unauthorized', 401);
  const sess = await env.DB.prepare('SELECT * FROM sessions WHERE token = ?').bind(token).first();
  if (!sess) return err('unauthorized', 401);
  const photo = await env.DB.prepare('SELECT * FROM job_photos WHERE id = ? AND company_id = ?').bind(photoId, sess.company_id).first();
  if (!photo?.r2_key) return err('not found', 404);
  const obj = await env.PHOTOS.get(photo.r2_key);
  if (!obj) return err('not found', 404);
  const body = await obj.arrayBuffer();
  return new Response(body, {
    headers: {
      'content-type': photo.content_type || 'image/jpeg',
      'cache-control': 'private, max-age=3600',
      ...cors(),
    },
  });
}

// ── buildings / invites / replies ─────────────────────────────────────────────
async function handleBuildingCreate(env: Env, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const name = String(body.name || '').trim().slice(0, 80);
  if (!name) return err('name required', 400);
  const levels = Math.min(7, Math.max(1, Number(body.levels) || 3));
  const b = await ensureBuilding(env, { name, levels });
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
  await env.DB.prepare('UPDATE shifts SET status = ?, updated_at = ? WHERE id = ? AND company_id = ?')
    .bind('closed', nowMs(), String(body.shift_id || ''), sess.company_id).run();
  return json({ ok: true });
}

async function handleJobReply(env: Env, jobId: string, request: Request, sess: any): Promise<Response> {
  const body: any = await request.json().catch(() => ({}));
  const reply = String(body.reply || '').trim().slice(0, 300);
  if (!reply) return err('reply required', 400);
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ? AND company_id = ?').bind(jobId, sess.company_id).first();
  if (!job) return err('job not found', 404);
  await env.DB.prepare('UPDATE jobs SET manager_reply = ?, updated_at = ? WHERE id = ?').bind(reply, nowMs(), jobId).run();
  await env.DB.prepare('INSERT INTO messages (id, shift_id, company_id, building_slug, job_id, from_role, from_name, original_text, original_lang, translations_json, kind, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(uid('ms'), job.shift_id, sess.company_id, job.building_slug, jobId, sess.role, sess.name, reply, 'ko', '{}', 'reply', nowMs()).run();
  return json({ ok: true });
}

// ── main fetch ────────────────────────────────────────────────────────────────
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });

    if (!path.startsWith('/api/')) {
      // static assets fallback (when not intercepted by assets binding)
      try { return await env.ASSETS.fetch(request); } catch { return new Response('Not found', { status: 404 }); }
    }

    try {
      if (path === '/api/health') return json({ ok: true, version: VERSION, name: 'NightOps', ts: nowMs() });
      if (path === '/api/catalog') return json({ companies: COMPANY_PRESETS, buildings: BUILDING_CATALOG });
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
      const replyMatch = path.match(/^\/api\/jobs\/([^/]+)\/reply$/);
      if (replyMatch && request.method === 'POST') return await handleJobReply(env, replyMatch[1], request, sess);

      return err('not found', 404);
    } catch (e: any) {
      return err(e?.message || 'internal error', 500);
    }
  },
};
