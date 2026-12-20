// NightOps AI — floating assistant grounded 100% in the caller's strictly tenant-isolated D1 data
// (current shift, jobs, Car Memory, messages + 30-day weekly-rotation history).
import { matchTags, TAG_DEFS } from '../../src/shared/glossary';

export interface AiJob {
  id: string; floor_code: string; pillar_code: string; plate: string | null; model: string | null;
  tags: string[]; status: string; worker_name: string | null; route_order: number;
  started_at: number | null; done_at: number | null; duration_sec: number | null;
  route_section?: string | null;
  note?: string | null;
}

export interface AiContext {
  role: 'worker' | 'manager';
  name: string;
  company: string;
  building: string;
  today: string;
  now: number;
  shift: { id: string; date: string; status: string; starts_at: number } | null;
  jobs: AiJob[];
  current_job: AiJob | null;
  vehicles: Array<{ plate_key: string; model: string; color: string; size_class?: string | null; notes: string; scratch_notes: string[]; last_floor_code?: string | null; last_pillar_code?: string | null; seen_count: number }>;
  messages: Array<{ from_role: string; from_name: string; text: string; uz?: string; created_at: number }>;
  team: Array<{ session_id: string; name: string; role: string; done: number; total: number; issues: number; cant_find: number; skipped: number; avg_sec: number | null; current: string | null; online: boolean }> | null;
  history30: {
    days: Array<{ date: string; total: number; done: number; avg_sec: number | null; workers: Record<string, { done: number; avg_sec: number | null; issues: number }> }>;
    worker_totals: Array<{ name: string; nights: number; cars: number; avg_sec: number | null; issues: number }>;
    rotation: Array<{ plate_key: string; model: string; dates_seen: string[]; last_floor: string; last_pillar: string; times_seen: number; weekly_repeat: boolean }>;
  };
  history_summary: string;
  holidays_note?: string | null;
}

export interface AiVehicleInfo {
  plate: string; model: string; color: string; size_class: 'small' | 'sedan' | 'suv'; notes: string;
}
export interface AiCarInfo {
  floor: string | null; pillar: string | null; plate: string | null; model_text: string | null; tags: string[]; note_original: string | null;
}
export interface AiRerouteAction { type: 'reroute'; floor: string; pillar: string }
/** Car photo/note understood by the assistant → 1-tap Save to Car Memory / Add to Shift card. */
export interface AiSaveCarAction { type: 'save_car'; vehicle: AiVehicleInfo | null; car: AiCarInfo }

/** v3.0.14 — the assistant can control the app: append cars, edit/complete/delete a job, set the shift. */
export interface AiCarInput { floor: string | null; pillar: string | null; plate: string | null; model_text: string | null; tags: string[]; note_original: string | null }
export interface AiJobMatch { plate?: string | null; pillar?: string | null; floor?: string | null }
export interface AiAddCarsAction { type: 'add_cars'; cars: AiCarInput[] }
export interface AiUpdateJobAction {
  type: 'update_job'; job_id: string | null; match: AiJobMatch;
  patch: { floor?: string; pillar?: string; plate?: string | null; model_text?: string | null; tags?: string[]; note_original?: string | null; status?: string };
}
export interface AiCompleteJobAction { type: 'complete_job'; job_id: string | null; match: AiJobMatch }
export interface AiDeleteJobAction { type: 'delete_job'; job_id: string | null; match: AiJobMatch }
export interface AiSetShiftAction { type: 'set_shift'; date?: string | null; starts_at?: string | null; ends_at?: string | null; status?: string | null }
export type AiAction = AiRerouteAction | AiSaveCarAction | AiAddCarsAction | AiUpdateJobAction | AiCompleteJobAction | AiDeleteJobAction | AiSetShiftAction;

export interface AiResult {
  reply: string;
  action: AiAction | null;
  /** v3.0.14 — all structured actions returned by the model (add/update/delete/complete/set_shift/reroute/save_car). */
  actions?: AiAction[];
  model: string;
  fallback?: boolean;
}

export interface AiImageInput { data: string; mime: string }
export interface AiChatOpts {
  image?: AiImageInput | null;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  /** Deterministic cars the server parser already found in the user's message (boss's Korean car list). */
  detectedCars?: Array<{ floor: string; pillar: string; plate: string | null; tags: string[]; note_original: string | null }>;
}

export interface AiEnv {
  AI?: { run: (m: string, i: unknown) => Promise<any> };
  AI_MODEL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  UPSTAGE_API_KEY?: string;
  UPSTAGE_MODEL?: string;
}

export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const UPSTAGE_DEFAULT_MODEL = 'solar-pro-4';
const AI_TAG_KEYS = ['scratch_caution', 'wax', 'sticker', 'all_glass', 'glass_coating', 'lower_body', 'wheel', 'interior', 'trunk', 'mats', 'key_handover', 'ev_caution', 'extra_care'];
const AI_JOB_STATUSES = ['queued', 'in_progress', 'done', 'skipped', 'issue', 'cant_find'];
const AI_SHIFT_STATUSES = ['dispatched', 'active', 'closed'];

/** Fetch with a hard timeout so a slow provider can never hang /api/ai/chat. */
async function fetchT(url: string, init: RequestInit, ms = 14_000): Promise<Response> {
  const anyAbort: any = (globalThis as any).AbortSignal;
  const signal = anyAbort && typeof anyAbort.timeout === 'function' ? anyAbort.timeout(ms) : undefined;
  return fetch(url, signal ? { ...init, signal } : init);
}

export function normTimeHHMM(v: any): string | null {
  const m = String(v ?? '').trim().match(/^(\d{1,2})\s*(?::|시|\.)?\s*(\d{1,2})?/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = m[2] !== undefined ? Number(m[2]) : 0;
  if (!(h >= 0 && h <= 23) || !(mi >= 0 && mi <= 59)) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

function normPlate4(v: any): string | null {
  const d = String(v ?? '').replace(/[^0-9]/g, '');
  return d ? d.slice(-4) : null;
}
function normFloor(v: any): string | null {
  const s = String(v ?? '').toUpperCase().replace(/\s+/g, '');
  if (/^B[1-7]$/.test(s)) return s;
  const m = s.match(/^([1-7])(층|F)?$/);
  return m ? `B${m[1]}` : null;
}
function normPillar(v: any): string | null {
  const s = String(v ?? '').toUpperCase().replace(/\s+/g, '');
  const m = s.match(/^([A-F])-?(\d{1,2})$/);
  return m ? `${m[1]}${String(Number(m[2])).padStart(2, '0')}` : null;
}
function normSizeClass(v: any): 'small' | 'sedan' | 'suv' {
  const t = String(v ?? '').toLowerCase();
  if (/compact|small|경차|소형|kichik|mini/.test(t)) return 'small';
  if (/suv|대형|large|katta|truck|van|카니발|palisa|palisade/.test(t)) return 'suv';
  return 'sedan';
}

/** Gemini 2.5 Flash (multimodal Vision + Chat) — primary model when GEMINI_API_KEY is set. */
export async function geminiGenerate(env: AiEnv, opts: {
  system: string;
  parts: Array<{ text?: string; inline?: AiImageInput }>;
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ text: string; model: string } | null> {
  if (!env.GEMINI_API_KEY) return null;
  const model = env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;
  const body: any = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{
      role: 'user',
      parts: opts.parts.map((p) => (p.inline ? { inline_data: { mime_type: p.inline.mime || 'image/jpeg', data: p.inline.data } } : { text: p.text || '' })),
    }],
    generationConfig: {
      temperature: opts.temperature ?? 0.2,
      maxOutputTokens: opts.maxTokens ?? 900,
      ...(opts.json ? { responseMimeType: 'application/json' } : {}),
    },
  };
  const res = await fetchT(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`gemini_${res.status}`);
  const data: any = await res.json();
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p: any) => p?.text || '').join('').trim();
  if (!text) return null;
  return { text, model: `gemini:${model}` };
}

/** Upstage Solar (solar-pro) — Korean-first chat model; preferred for Korean-heavy dispatch & Korean questions. */
export async function upstageGenerate(env: AiEnv, opts: {
  system: string;
  userText: string;
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
}): Promise<{ text: string; model: string } | null> {
  if (!env.UPSTAGE_API_KEY) return null;
  const model = env.UPSTAGE_MODEL || UPSTAGE_DEFAULT_MODEL;
  const body: any = {
    model,
    messages: [
      { role: 'system', content: opts.system },
      { role: 'user', content: opts.userText },
    ],
    temperature: opts.temperature ?? 0.2,
    max_tokens: opts.maxTokens ?? 900,
    ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
  };
  const res = await fetchT('https://api.upstage.ai/v1/solar/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.UPSTAGE_API_KEY}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`upstage_${res.status}`);
  const data: any = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) return null;
  return { text, model: `upstage:${model}` };
}

const fmtMin = (sec: number | null | undefined): string => (sec && sec > 0 ? (sec / 60).toFixed(1) : '—');
const hhmm = (ts: number | null) => (ts ? new Date(ts + 9 * 3600_000).toISOString().slice(11, 16) : '—');

function detectRerouteRequest(message: string): { floor: string; pillar: string } | null {
  const m = message.trim();
  if (!m) return null;
  const intent = /reroute|re-?optimi[sz]e|re-?order|re-?sort|restart|from\s+(pillar|floor)|qayta\s+tartib|qayta\s+hisobla|dan\s+boshlab|boshlab\s+qayta|재정렬|다시\s*정렬|부터\s*(다시|재)|동선\s*(다시|변경)/i.test(m);
  if (!intent) return null;
  let floor = '';
  const fm = m.match(/\b(B[1-7])\b/i);
  if (fm) floor = fm[1].toUpperCase();
  else {
    const kor = m.match(/(?:지하\s*)?([1-7])\s*(?:층|f\b)/i) || m.match(/\b([1-7])\s*층/);
    if (kor) floor = `B${kor[1]}`;
  }
  const pm = m.match(/\b([A-Fa-f])\s?-?(\d{1,2})\b/);
  const pillar = pm ? `${pm[1].toUpperCase()}${String(pm[2]).padStart(2, '0')}` : '';
  if (floor && pillar) return { floor, pillar };
  return null;
}

function vehicleFor(ctx: AiContext, plateOrKey: string | null | undefined) {
  const key = String(plateOrKey || '').replace(/[^0-9]/g, '').slice(-4);
  if (!key) return null;
  return ctx.vehicles.find((v) => v.plate_key === key) || null;
}

function nextJob(ctx: AiContext): AiJob | null {
  return ctx.current_job
    || ctx.jobs.filter((j) => j.route_order && j.status === 'queued').sort((a, b) => a.route_order - b.route_order)[0]
    || null;
}

function rerouteReply(floor: string, pillar: string, lang: string): string {
  if (lang === 'ko') return `${floor} · ${pillar} 기둥부터 남은 동선을 다시 정렬했습니다. 완료한 차량은 그대로 두고, 대기 중인 차량만 새 순서로 안내합니다.`;
  return `${floor} · ${pillar} ustunidan qolgan marshrut qayta tartiblandi. Bajarilgan mashinalarga tegilmadi — faqat navbatdagi mashinalar yangi tartibda.`;
}

/** Deterministic, context-grounded fallback when Workers AI is unavailable or returns garbage. */
export function localAiReply(ctx: AiContext, message: string, lang: string, opts?: AiChatOpts): AiResult {
  const ko0 = lang === 'ko';
  if (opts?.image) {
    return {
      reply: ko0
        ? '사진을 읽는 모델에 지금 연결하지 못했습니다. 잠시 후 다시 시도하거나, 사진 속 번호판 뒤 4자리와 차종을 함께 적어 주세요.'
        : "Rasmni o'qish modeliga hozir ulanib bo'lmadi. Birozdan so'ng qayta urinib ko'ring yoki rasmda ko'ringan raqamning oxirgi 4 xonasi va mashina modelini yozib yuboring.",
      action: null, model: 'nightops-rules', fallback: true,
    };
  }
  const q = message.trim();
  const lower = q.toLowerCase();
  const rr = detectRerouteRequest(q);
  if (rr && ctx.jobs.some((j) => j.status === 'queued' || j.status === 'in_progress')) {
    return { reply: rerouteReply(rr.floor, rr.pillar, lang), action: { type: 'reroute', floor: rr.floor, pillar: rr.pillar }, model: 'nightops-rules', fallback: true };
  }
  const done = ctx.jobs.filter((j) => j.status === 'done').length;
  const total = ctx.jobs.length;
  const remaining = ctx.jobs.filter((j) => ['queued', 'in_progress', 'cant_find'].includes(j.status)).length;
  const durs = ctx.jobs.filter((j) => j.status === 'done').map((j) => j.duration_sec || 0).filter((d) => d > 0);
  const avg = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
  const next = nextJob(ctx);
  const nextCar = next ? `${next.floor_code} · ${next.pillar_code} ${next.plate || ''}`.trim() : '';

  const ko = lang === 'ko';
  const wantsHistory = /last week|previous|history|30.?day|rotation|trend|지난주|지난달|최근|30일|기록|추세|o'?tgan|oldin|tarix|statistika/i.test(lower);
  const wantsSlow = /slow|stuck|late|problem|issue|delay|sekin|kechik|muammo|느린|지연|문제|막힌/i.test(lower);
  const wantsNotice = /notice|announcement|message|draft|공지|안내|문구|xabar|e'?lon|matn/i.test(lower);
  const wantsCar = /car|plate|memory|4483|차량|기억|mashina|xotira/i.test(lower) && /(\d{4})/.test(lower);
  const wantsSummary = /summary|status|progress|how|report|holat|hisobot|umumiy|현황|요약|진행|어때|알려|qanday/i.test(lower) || lower.length < 12;

  // Specific plate / car memory lookup
  if (wantsCar) {
    const digits = (lower.match(/(\d{4})/) || [])[1];
    const v = vehicleFor(ctx, digits);
    if (v) {
      return {
        reply: ko
          ? `${v.plate_key} 차량: ${[v.model, v.color].filter(Boolean).join(' · ') || '모델 정보 없음'} · ${v.notes || '메모 없음'}${v.scratch_notes?.length ? ` · 기스: ${v.scratch_notes.slice(-1)[0]}` : ''} · 마지막 위치 ${v.last_floor_code || '—'} ${v.last_pillar_code || ''} · ${v.seen_count || 0}회 세차`
          : `${v.plate_key} mashina: ${[v.model, v.color].filter(Boolean).join(' · ') || 'model noma\'lum'} · ${v.notes || 'eslatma yo\'q'}${v.scratch_notes?.length ? ` · tirnalish: ${v.scratch_notes.slice(-1)[0]}` : ''} · oxirgi joy ${v.last_floor_code || '—'} ${v.last_pillar_code || ''} · ${v.seen_count || 0} marta yuvilgan`,
        action: null, model: 'nightops-rules', fallback: true,
      };
    }
    if (digits) {
      return {
        reply: ko ? `${digits} 번호 차량은 차량 기억에 아직 없습니다. HUD에서 모델·메모를 저장해 두면 다음 방문에 자동으로 뜹니다.`
          : `${digits} mashina xotirada topilmadi. HUD'da model va eslatma saqlasangiz, keyingi safar avtomatik chiqadi.`,
        action: null, model: 'nightops-rules', fallback: true,
      };
    }
  }

  // 30-day history / weekly rotation
  if (wantsHistory) {
    const days = ctx.history30.days;
    const past = days.filter((d) => d.date !== ctx.today).slice(-7);
    const repeat = ctx.history30.rotation.filter((r) => r.weekly_repeat).slice(0, 5);
    const lastWeekSame = days.find((d) => {
      const diff = Math.round((new Date(`${ctx.today}T00:00:00Z`).getTime() - new Date(`${d.date}T00:00:00Z`).getTime()) / 86400000);
      return diff >= 5 && diff <= 9;
    });
    const lines: string[] = [];
    if (ko) {
      lines.push(`최근 30일 기록: ${days.length}일 · 총 ${days.reduce((a, d) => a + d.done, 0)}대 · 평균 ${fmtMin(ctx.history30.days.length ? Math.round(days.reduce((a, d) => a + (d.avg_sec || 0), 0) / Math.max(1, days.filter((d) => d.avg_sec).length)) : null)}분/대`);
      if (lastWeekSame) lines.push(`지난주 같은 요일(${lastWeekSame.date}): ${lastWeekSame.done}/${lastWeekSame.total}대 · 평균 ${fmtMin(lastWeekSame.avg_sec)}분/대 · 오늘은 ${done}/${total}대, 평균 ${fmtMin(avg)}분/대`);
      if (repeat.length) lines.push(`주간 반복 차량: ${repeat.map((r) => `${r.plate_key}(${r.model || '차종?'} · ${r.last_floor || ''} ${r.last_pillar || ''})`).join(', ')}`);
      if (past.length) lines.push(`최근 영업일: ${past.map((d) => `${d.date.slice(5)} ${d.done}대`).join(' · ')}`);
    } else {
      lines.push(`Oxirgi 30 kun: ${days.length} kun · jami ${days.reduce((a, d) => a + d.done, 0)} mashina · o'rtacha ${fmtMin(avg)} daq/mashina`);
      if (lastWeekSame) lines.push(`O'tgan hafta shu kuni (${lastWeekSame.date}): ${lastWeekSame.done}/${lastWeekSame.total} ta · o'rtacha ${fmtMin(lastWeekSame.avg_sec)} daq · bugun ${done}/${total}, o'rtacha ${fmtMin(avg)} daq`);
      if (repeat.length) lines.push(`Har hafta takrorlanadigan mashinalar: ${repeat.map((r) => `${r.plate_key}(${r.model || '?'} · ${r.last_floor || ''} ${r.last_pillar || ''})`).join(', ')}`);
      if (past.length) lines.push(`So'nggi kunlar: ${past.map((d) => `${d.date.slice(5)} ${d.done} ta`).join(' · ')}`);
    }
    return { reply: lines.join('\n'), action: null, model: 'nightops-rules', fallback: true };
  }

  // Manager: draft Korean HQ / resident notice
  if (ctx.role === 'manager' && wantsNotice) {
    const notice = `[NightOps 안내]\n${ctx.building} 지하주차장 세차 안내\n- 일시: ${ctx.shift?.date || ctx.today} 야간\n- 대상: ${total}대 (${done}대 완료)\n- 작업 시간: 21:00~03:00\n- 협조 사항: 차량 키는 대시보드 또는 기둥 보관함에 두어 주세요. 기스 주의 차량은 작업 전 사진 촬영 후 진행합니다.\n문의: 관리사무소`;
    return { reply: (ko ? '관리사무소 공지 초안입니다:\n\n' : 'Boshqaruv idorasiga xabar qoralamasi:\n\n') + notice, action: null, model: 'nightops-rules', fallback: true };
  }

  // Manager: slow / stuck cars
  if (ctx.role === 'manager' && wantsSlow) {
    const now = ctx.now;
    const stuck = ctx.jobs.filter((j) => j.status === 'in_progress' && j.started_at && now - j.started_at > 20 * 60_000);
    const alerts = ctx.jobs.filter((j) => j.status === 'issue' || j.status === 'cant_find');
    const lines: string[] = [];
    if (ko) {
      lines.push(`⚠ 지연/문제 차량: 진행 중 20분 초과 ${stuck.length}대 · 문제 ${ctx.jobs.filter((j) => j.status === 'issue').length}대 · 못찾음 ${ctx.jobs.filter((j) => j.status === 'cant_find').length}대`);
      stuck.slice(0, 5).forEach((j) => lines.push(`• 진행 지연: ${j.floor_code} ${j.pillar_code} ${j.plate || ''} (${j.worker_name || '미배정'}) — ${Math.round((now - (j.started_at || now)) / 60000)}분 경과`));
      alerts.slice(0, 5).forEach((j) => lines.push(`• ${j.status === 'issue' ? '문제' : '못찾음'}: ${j.floor_code} ${j.pillar_code} ${j.plate || ''} (${j.worker_name || '미배정'})`));
    } else {
      lines.push(`⚠ Sekin / muammoli mashinalar: 20 daqdan oshgan ${stuck.length} ta · muammo ${ctx.jobs.filter((j) => j.status === 'issue').length} ta · topilmadi ${ctx.jobs.filter((j) => j.status === 'cant_find').length} ta`);
      stuck.slice(0, 5).forEach((j) => lines.push(`• Sekin: ${j.floor_code} ${j.pillar_code} ${j.plate || ''} (${j.worker_name || 'tayinlanmagan'}) — ${Math.round((now - (j.started_at || now)) / 60000)} daq`));
      alerts.slice(0, 5).forEach((j) => lines.push(`• ${j.status === 'issue' ? 'Muammo' : 'Topilmadi'}: ${j.floor_code} ${j.pillar_code} ${j.plate || ''} (${j.worker_name || 'tayinlanmagan'})`));
    }
    return { reply: lines.join('\n'), action: null, model: 'nightops-rules', fallback: true };
  }

  // Worker: next car / route question
  if (ctx.role === 'worker' && (/next|keyingi|다음|qaysi|어디/i.test(lower) || wantsSummary) && nextCar) {
    const v = vehicleFor(ctx, next?.plate);
    const sizeNote = next?.tags?.length ? ` · ${next.tags.join(', ')}` : '';
    const koText = `지금 차량: ${nextCar}${v ? ` (${[v.model, v.color].filter(Boolean).join(' ')})` : ''}${sizeNote ? ` · 주의: ${sizeNote}` : ''}\n남은 차량 ${remaining}대 · 완료 ${done}/${total}대 · 평균 ${fmtMin(avg)}분/대`;
    const uzText = `Hozirgi mashina: ${nextCar}${v ? ` (${[v.model, v.color].filter(Boolean).join(' ')})` : ''}${sizeNote ? ` · e'tibor: ${sizeNote}` : ''}\nQolgan ${remaining} ta · bajarildi ${done}/${total} · o'rtacha ${fmtMin(avg)} daq`;
    return { reply: ko ? koText : uzText, action: null, model: 'nightops-rules', fallback: true };
  }

  // General role-aware summary
  if (ctx.role === 'manager') {
    const teamLines = (ctx.team || []).filter((w) => w.role === 'worker' || (ctx.team || []).length === 1).map((w) => `• ${w.name}: ${w.done}/${w.total}대 · 평균 ${fmtMin(w.avg_sec)}분 · 문제 ${w.issues} · 못찾음 ${w.cant_find}${w.current ? ` · 현재 ${w.current}` : ''}`);
    const days = ctx.history30.days;
    const total30 = days.reduce((a, d) => a + d.done, 0);
    const lines = ko
      ? [
          `📊 ${ctx.building} · ${ctx.shift?.date || ctx.today} 현황`,
          `완료 ${done}/${total}대 · 진행 중 ${ctx.jobs.filter((j) => j.status === 'in_progress').length}대 · 남음 ${remaining}대 · 평균 ${fmtMin(avg)}분/대`,
          ...(teamLines.length ? ['팀원:', ...teamLines] : []),
          `최근 30일: ${days.length}일 · ${total30}대 완료${ctx.holidays_note ? `\n📅 ${ctx.holidays_note}` : ''}`,
        ]
      : [
          `📊 ${ctx.building} · ${ctx.shift?.date || ctx.today} holati`,
          `Bajarildi ${done}/${total} · jarayonda ${ctx.jobs.filter((j) => j.status === 'in_progress').length} · qoldi ${remaining} · o'rtacha ${fmtMin(avg)} daq/mashina`,
          ...(teamLines.length ? ['Jamoa:', ...teamLines] : []),
          `Oxirgi 30 kun: ${days.length} kun · ${total30} mashina${ctx.holidays_note ? `\n📅 ${ctx.holidays_note}` : ''}`,
        ];
    return { reply: lines.join('\n'), action: null, model: 'nightops-rules', fallback: true };
  }

  const v = vehicleFor(ctx, next?.plate);
  const lines = ko
    ? [
        nextCar ? `지금은 ${nextCar}${v ? ` (${[v.model, v.color].filter(Boolean).join(' ')})` : ''} 입니다.` : '오늘 배정된 차량이 모두 끝났습니다. 수고했어요! 🎉',
        `완료 ${done}/${total}대 · 남음 ${remaining}대 · 평균 ${fmtMin(avg)}분/대${ctx.holidays_note ? `\n📅 ${ctx.holidays_note}` : ''}`,
      ]
    : [
        nextCar ? `Hozir ${nextCar}${v ? ` (${[v.model, v.color].filter(Boolean).join(' ')})` : ''} navbatda.` : 'Bugungi barcha mashinalar bajarildi! 🎉',
        `Bajarildi ${done}/${total} · qoldi ${remaining} · o'rtacha ${fmtMin(avg)} daq/mashina${ctx.holidays_note ? `\n📅 ${ctx.holidays_note}` : ''}`,
      ];
  return { reply: lines.join('\n'), action: null, model: 'nightops-rules', fallback: true };
}

function extractJson(text: string): any | null {
  const s = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch { /* try substring */ }
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end + 1)); } catch { return null; }
  }
  return null;
}

export function buildSystemPrompt(ctx: AiContext, lang: string, withImage: boolean, detectedCars?: AiChatOpts['detectedCars']): string {
  const langRule = lang === 'ko' ? 'Reply in natural Korean (한국어).' : "Reply in natural Uzbek (Latin script, o'zbekcha).";
  const roleRule = ctx.role === 'manager'
    ? 'You are the MANAGER assistant: summarize live worker progress/KPIs, flag slow or stuck cars (in_progress started >20 min, issue, cant_find), draft Korean HQ/resident notices when asked (draft in Korean inside the reply), and compare against the 30-day history.'
    : "You are the WORKER assistant: answer route/car/tag/SOP questions, compare tonight to last week's rotation, guide the next car, and you can control the app with actions (below).";
  const hudTruth = ctx.role === 'worker' && ctx.current_job
    ? `HUD GROUND TRUTH: the worker's "Next car" HUD currently shows current_job = ${ctx.current_job.floor_code} · ${ctx.current_job.pillar_code} ${ctx.current_job.plate || ''} (route_order ${ctx.current_job.route_order}). If asked which car is next ("keyingi mashina qaysi?" / 다음 차량), name THIS car as the current/next car and treat the other queued jobs as coming after it.`
    : '';
  const photoRule = [
    'You ARE multimodal and you CAN see and read photos the user attaches: car photos (number plate — keep ONLY the last 4 digits, make/model, colour, body size), parking pillar signs (e.g. "B5 · A04" or "A04"), wall/floor maps, KakaoTalk/iMessage dispatch screenshots and paper notes.',
    'NEVER say that you cannot view, open, read or process images, and never mention models, APIs, quotas or Workers AI limits. If an image is attached, just read it.',
    'When a car photo (or a photo + prompt) identifies a car, ALWAYS answer with an action of type "save_car" so the app shows a 1-tap "Save to Car Memory" / "Add to Shift" card:',
    '{"type":"save_car","vehicle":{"plate":"<last 4 digits>","model":"<e.g. BMW 5>","color":"<Black/White/...>","size_class":"small|sedan|suv","notes":"<short visible detail or empty>"},"car":{"floor":"B5"|null,"pillar":"A04"|null,"plate":"<last 4 digits>"|null,"model_text":"<model>"|null,"tags":[],"note_original":"<visible note>"|null}}',
    'Only fill floor/pillar when they are visible in the photo or written in the user text; otherwise use null. size_class: small = 경차/compact, sedan = sedan, suv = SUV/대형.',
    'If the photo is not a car (e.g. a dispatch list or wall map), read its text/list into the reply and, when cars are readable, still use save_car for the first car and list the rest in the reply.',
  ].join(' ');
  const actionsRule = [
    'ACTIONS — you control the whole app. When the user sends/pastes cars, asks to add/edit/delete/complete a car, or asks to add/update the shift or schedule, DO IT by returning actions (the server executes them in D1 and the app refreshes live). Never tell the user to add or edit it manually.',
    'Return STRICT JSON only, no markdown: {"reply":"<short confirmation>","actions":[ ... ]}',
    'Action shapes:',
    '- {"type":"add_cars","cars":[{"floor":"B5","pillar":"B19","plate":"2097","model_text":null,"tags":["scratch_caution","wax","all_glass","lower_body","wheel","extra_care"],"note_original":"기스주의, Wax 세차, ..."}]} — APPENDS the cars to today\'s active shift without touching cars already done. A pasted boss list (Korean lines like "4735 B14" or "2097 B19 기스주의, Wax 세차, 전체유리신경, 하단 신경, 휠 신경!!!!!!!!!!!!" after a floor line like "5층") MUST become add_cars with EVERY car. Floor line "N층" = B<N>; a pillar is the letter+number token (A12, B19, C26…); the 4-digit number is the plate last-4. "!!!!!!!!" or "세차 신경" means tag extra_care.',
    '- {"type":"update_job","job_id":"<id from CONTEXT jobs or omit>","match":{"plate":"4735","pillar":"B14","floor":"B5"},"patch":{"floor":"B5","pillar":"B14","plate":"4735","model_text":"BMW 5","tags":["wax"],"note_original":"...","status":"queued|in_progress|done|skipped|issue|cant_find"}} — edits any field of a car in today\'s shift.',
    '- {"type":"delete_job","job_id":"<id or omit>","match":{"plate":"4735","pillar":"B14"}} — removes a car from the shift.',
    '- {"type":"complete_job","job_id":"<id or omit>","match":{"plate":"4735","pillar":"B14"}} — marks a car done.',
    '- {"type":"set_shift","date":"YYYY-MM-DD","starts_at":"HH:MM","ends_at":"HH:MM","status":"dispatched|active|closed"} — adds or updates the shift / schedule times.',
    '- {"type":"reroute","floor":"B5","pillar":"A12"} — re-orders remaining cars from that pillar.',
    `Allowed tag keys: ${AI_TAG_KEYS.join(', ')}. Tags in CONTEXT jobs / detected cars already use these keys.`,
    'If the user only asks a question (no change wanted), return "actions":[]. reply: at most 3 short sentences; when you executed actions, say exactly what changed (count and floor · pillar · plate).',
    detectedCars?.length ? `PARSER_DETECTED_CARS (deterministic parser read these from the message; when the user wants them added, include ALL of them in one add_cars action): ${JSON.stringify(detectedCars)}` : '',
  ].filter(Boolean).join('\n');
  // Compact context: keep it well under provider limits so replies stay fast.
  const rot = [...ctx.history30.rotation].sort((a, b) => Number(!!b.weekly_repeat) - Number(!!a.weekly_repeat)).slice(0, 15);
  return [
    'You are NightOps AI, embedded in an underground car-wash operations app (Korean apartment car-wash crews; underground parking floors B1–B7).',
    roleRule,
    langRule,
    photoRule,
    actionsRule,
    'Ground EVERY claim 100% in the CONTEXT below. If the data is not in context, say so briefly. Never invent plates, names or numbers. Plates are privacy-truncated to last 4 digits — never expand them.',
    'Use action reroute only when the user explicitly asks to reroute/re-order remaining cars. Use action save_car when a single car is identified from a photo (offer the save card). Use add_cars / update_job / delete_job / complete_job / set_shift for everything else.',
    ctx.holidays_note ? `Holiday note: ${ctx.holidays_note}` : '',
    hudTruth,
    withImage ? 'An image is attached to this message — read it carefully (plate last 4 digits, model, colour, size, pillar/floor signs).' : '',
    `CONTEXT:\n${JSON.stringify({
      role: ctx.role, name: ctx.name, company: ctx.company, building: ctx.building, today: ctx.today,
      shift: ctx.shift, jobs: ctx.jobs, current_job: ctx.current_job, vehicles: ctx.vehicles.slice(0, 60),
      messages: ctx.messages.slice(-8), team: ctx.team,
      history_summary: ctx.history_summary,
      history30_days: ctx.history30.days.slice(-10),
      worker_totals_30d: ctx.history30.worker_totals,
      rotation_memory: rot,
    })}`,
  ].filter(Boolean).join('\n\n');
}

/** Map a model-provided tag (key, Korean label or phrase) to an allowlisted TagKey. */
function normAiTag(x: any): string | null {
  const s = String(x ?? '').trim();
  if (!s) return null;
  if (AI_TAG_KEYS.includes(s)) return s;
  const lower = s.toLowerCase();
  const byKey = AI_TAG_KEYS.find((k) => k.toLowerCase() === lower);
  if (byKey) return byKey;
  const byKo = (Object.keys(TAG_DEFS) as Array<keyof typeof TAG_DEFS>).find((k) => TAG_DEFS[k].ko === s || TAG_DEFS[k].ko.replace(/\s+/g, '') === s.replace(/\s+/g, ''));
  if (byKo && AI_TAG_KEYS.includes(byKo as string)) return byKo as string;
  const matched = matchTags(s).filter((k) => AI_TAG_KEYS.includes(k));
  return matched[0] ?? null;
}
function normAiTags(list: any): string[] {
  const arr = Array.isArray(list) ? list : (typeof list === 'string' ? list.split(/[,\/·]/) : []);
  const out: string[] = [];
  for (const x of arr) {
    const k = normAiTag(x);
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

function parseJobMatch(act: any): AiJobMatch {
  const m = (act && typeof act.match === 'object' && act.match) || {};
  return {
    plate: normPlate4(m.plate ?? m.plate_last4 ?? act.plate),
    pillar: normPillar(m.pillar ?? m.bay ?? act.pillar),
    floor: normFloor(m.floor ?? act.floor),
  };
}

export function parseAction(act: any, ctx: AiContext, rrIntent: { floor: string; pillar: string } | null): AiAction | null {
  if (!act || typeof act !== 'object') {
    return rrIntent ? { type: 'reroute', floor: rrIntent.floor, pillar: rrIntent.pillar } : null;
  }
  if (act.type === 'reroute') {
    let floor = String(act.floor || '').toUpperCase().trim();
    let pillar = String(act.pillar || '').toUpperCase().replace(/\s+/g, '');
    if (/^[1-7]$/.test(floor)) floor = `B${floor}`;
    const pm = pillar.match(/^([A-F])-?(\d{1,2})$/);
    if (pm && /^B[1-7]$/.test(floor)) {
      pillar = `${pm[1]}${String(Number(pm[2])).padStart(2, '0')}`;
      return { type: 'reroute', floor, pillar };
    }
    return rrIntent ? { type: 'reroute', floor: rrIntent.floor, pillar: rrIntent.pillar } : null;
  }
  // ── v3.0.14 app-control actions ──────────────────────────────────────────────
  if (act.type === 'add_cars' || act.type === 'add_cars_to_shift' || act.type === 'add_jobs') {
    const rawCars: any[] = Array.isArray(act.cars) ? act.cars : Array.isArray(act.jobs) ? act.jobs : [];
    let lastFloor: string | null = null;
    const cars: AiCarInput[] = [];
    for (const c of rawCars) {
      if (!c || typeof c !== 'object') continue;
      const pillar = normPillar(c.pillar ?? c.bay ?? c.pillar_code);
      if (!pillar) continue; // every shift car needs its pillar to be placed on the route
      const plate = normPlate4(c.plate ?? c.plate_last4 ?? c.plate_key);
      const floor: string = normFloor(c.floor ?? c.floor_code) || lastFloor || ctx.current_job?.floor_code || ctx.jobs[0]?.floor_code || 'B1';
      lastFloor = floor;
      const model = String(c.model_text ?? c.model ?? '').trim().slice(0, 40) || null;
      const note = c.note_original ?? c.note ?? null;
      cars.push({
        floor, pillar, plate, model_text: model,
        tags: normAiTags(c.tags), note_original: note ? String(note).slice(0, 200) : null,
      });
    }
    return cars.length ? { type: 'add_cars', cars } : null;
  }
  if (act.type === 'update_job' || act.type === 'edit_job' || act.type === 'edit_car' || act.type === 'update_car') {
    const p = (act.patch && typeof act.patch === 'object' ? act.patch : null) || (act.changes && typeof act.changes === 'object' ? act.changes : null) || act;
    const patch: AiUpdateJobAction['patch'] = {};
    if ('floor' in p || 'floor_code' in p) { const f = normFloor(p.floor ?? p.floor_code); if (f) patch.floor = f; }
    if ('pillar' in p || 'pillar_code' in p || 'bay' in p) { const v = normPillar(p.pillar ?? p.pillar_code ?? p.bay); if (v) patch.pillar = v; }
    if ('plate' in p || 'plate_last4' in p || 'plate_key' in p) patch.plate = normPlate4(p.plate ?? p.plate_last4 ?? p.plate_key);
    if ('model_text' in p || 'model' in p) { const mv = p.model_text ?? p.model; patch.model_text = mv ? String(mv).trim().slice(0, 40) : null; }
    if ('tags' in p) patch.tags = normAiTags(p.tags);
    if ('note_original' in p || 'note' in p) { const nv = p.note_original ?? p.note; patch.note_original = nv ? String(nv).slice(0, 200) : null; }
    if ('status' in p) { const st = String(p.status || '').toLowerCase(); if (AI_JOB_STATUSES.includes(st)) patch.status = st; }
    const match = parseJobMatch(act);
    const jobId = act.job_id ? String(act.job_id).slice(0, 80) : null;
    if (!jobId && !match.plate && !match.pillar) return null;
    if (!Object.keys(patch).length) return null;
    return { type: 'update_job', job_id: jobId, match, patch };
  }
  if (act.type === 'complete_job' || act.type === 'complete_car' || act.type === 'mark_done' || act.type === 'finish_job') {
    const match = parseJobMatch(act);
    const jobId = act.job_id ? String(act.job_id).slice(0, 80) : null;
    if (!jobId && !match.plate && !match.pillar) return null;
    return { type: 'complete_job', job_id: jobId, match };
  }
  if (act.type === 'delete_job' || act.type === 'remove_job' || act.type === 'delete_car') {
    const match = parseJobMatch(act);
    const jobId = act.job_id ? String(act.job_id).slice(0, 80) : null;
    if (!jobId && !match.plate && !match.pillar) return null;
    return { type: 'delete_job', job_id: jobId, match };
  }
  if (act.type === 'set_shift' || act.type === 'update_shift' || act.type === 'schedule_shift') {
    const dateRaw = String(act.date ?? act.shift_date ?? '').trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : null;
    const starts = normTimeHHMM(act.starts_at ?? act.start ?? act.starts);
    const ends = normTimeHHMM(act.ends_at ?? act.end ?? act.ends);
    const stRaw = String(act.status ?? '').toLowerCase();
    const status = AI_SHIFT_STATUSES.includes(stRaw) ? stRaw : null;
    if (!date && !starts && !ends && !status) return null;
    return { type: 'set_shift', date, starts_at: starts, ends_at: ends, status };
  }
  if (act.type === 'save_car' || act.type === 'save_vehicle' || act.type === 'add_to_shift' || act.vehicle || act.car) {
    const vRaw = act.vehicle || act;
    const cRaw = act.car || act;
    const plate = normPlate4(vRaw.plate ?? cRaw.plate ?? cRaw.plate_last4 ?? act.plate);
    const model = String(vRaw.model || cRaw.model_text || cRaw.model || act.model || '').trim().slice(0, 40);
    const color = String(vRaw.color || act.color || '').trim().slice(0, 24);
    const notes = String(vRaw.notes || cRaw.notes || act.notes || '').trim().slice(0, 200);
    const pillar = normPillar(cRaw.pillar ?? act.pillar);
    const floor = normFloor(cRaw.floor ?? act.floor) || (pillar ? (ctx.current_job?.floor_code || ctx.jobs[0]?.floor_code || 'B1') : null);
    const tags: string[] = normAiTags(cRaw.tags);
    const noteOriginal = cRaw.note_original ? String(cRaw.note_original).slice(0, 200) : (notes || null);
    if (!plate && !pillar) return null;
    const vehicle: AiVehicleInfo | null = plate ? {
      plate, model, color, size_class: normSizeClass(vRaw.size_class ?? vRaw.size ?? act.size_class ?? model), notes,
    } : null;
    const car: AiCarInfo = {
      floor, pillar, plate, model_text: model || null, tags, note_original: noteOriginal,
    };
    return { type: 'save_car', vehicle, car };
  }
  return rrIntent ? { type: 'reroute', floor: rrIntent.floor, pillar: rrIntent.pillar } : null;
}

/** Parse every action a model returned (`actions: [...]` and the legacy single `action`). */
export function parseActions(parsed: any, ctx: AiContext, rrIntent: { floor: string; pillar: string } | null): AiAction[] {
  const out: AiAction[] = [];
  const seen = new Set<string>();
  const push = (a: AiAction | null) => {
    if (!a) return;
    const key = JSON.stringify(a);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(a);
  };
  const list: any[] = Array.isArray(parsed?.actions) ? parsed.actions : [];
  for (const raw of list) push(parseAction(raw, ctx, null));
  if (out.length === 0) {
    const single = parsed?.action ?? (parsed?.type ? parsed : null);
    push(parseAction(single, ctx, null));
  }
  if (out.length === 0 && rrIntent) push({ type: 'reroute', floor: rrIntent.floor, pillar: rrIntent.pillar });
  return out.slice(0, 25);
}

function parseModelOutput(raw: string, ctx: AiContext, rrIntent: { floor: string; pillar: string } | null): { reply: string; action: AiAction | null; actions: AiAction[] } {
  const parsed = extractJson(raw);
  const reply = parsed && typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : raw.trim();
  const actions = parseActions(parsed, ctx, null);
  if (rrIntent && !actions.some((a) => a.type === 'reroute')) actions.unshift({ type: 'reroute', floor: rrIntent.floor, pillar: rrIntent.pillar });
  const hasActive = ctx.jobs.some((j) => j.status === 'queued' || j.status === 'in_progress');
  const ok = actions.filter((a) => a.type !== 'reroute' || hasActive);
  return { reply, action: ok[0] ?? null, actions: ok };
}

/** Grounding guard for model-chosen add_cars: every added car's pillar (and plate, if given) must literally appear in the user's message. */
export function filterGroundedAddCars(actions: AiAction[], message: string): AiAction[] {
  const norm = (s: string) => String(s || '').toLowerCase().replace(/\s+/g, '');
  const msg = norm(message);
  const out: AiAction[] = [];
  for (const a of actions) {
    if (a.type !== 'add_cars') { out.push(a); continue; }
    const cars = a.cars.filter((c) => c.pillar && msg.includes(norm(c.pillar)) && (!c.plate || msg.includes(String(c.plate))));
    if (cars.length) out.push({ ...a, cars });
  }
  return out;
}

const resultOf = (raw: string, model: string, fallback: boolean, ctx: AiContext, rrIntent: { floor: string; pillar: string } | null): AiResult => {
  const { reply, action, actions } = parseModelOutput(raw, ctx, rrIntent);
  return { reply, action, actions, model, fallback };
};

const extractAiText = (out: any): string => {
  if (!out) return '';
  if (typeof out.response === 'string') return out.response;
  if (typeof out.result?.response === 'string') return out.result.response;
  if (typeof out.response?.content === 'string') return out.response.content;
  if (typeof out.choices?.[0]?.message?.content === 'string') return out.choices[0].message.content;
  if (typeof out.description === 'string') return out.description;
  return '';
};

/** Next-car question guard: the worker HUD always shows current_job as the next car.
 *  Small LLMs occasionally jump to a later queued car; rewrite only that mis-grounded reply. */
export function groundWorkerNextCar(reply: string, ctx: AiContext, userText: string, lang: string): string {
  if (ctx.role !== 'worker' || !ctx.current_job) return reply;
  if (!/(keyingi\s+mashina|next\s+car|다음\s*(?:차량|차)|navbatdagi\s+mashina)/i.test(userText)) return reply;
  const cur = ctx.current_job;
  const low = reply.toLowerCase();
  const mentionsCur = (!!cur.plate && reply.includes(cur.plate)) || (!!cur.pillar_code && low.includes(cur.pillar_code.toLowerCase()));
  if (mentionsCur) return reply;
  return localAiReply(ctx, userText, lang).reply;
}

export async function runAiChat(env: AiEnv, ctx: AiContext, message: string, lang: string, opts: AiChatOpts = {}): Promise<AiResult> {
  const rrIntent = detectRerouteRequest(message);
  const image = opts.image && opts.image.data ? opts.image : null;
  const historyText = opts.history?.length
    ? `Recent conversation (context only):\n${opts.history.slice(-8).map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${String(h.text || '').slice(0, 500)}`).join('\n')}\n\n`
    : '';
  const userText = message || (image ? (lang === 'ko' ? '이 사진을 보고 차량 정보를 알려주고 저장할 수 있게 해줘.' : "Bu rasmni ko'rib mashina ma'lumotlarini aytib, saqlashga tayyorlab ber.") : '');
  const sys = buildSystemPrompt(ctx, lang, !!image, opts.detectedCars);

  // 1) Primary text/vision models:
  //    · image attached  → Gemini 2.5 Flash (multimodal Vision) first
  //    · Korean-heavy text (Hangul present or KO UI / dispatch copy) → Upstage Solar first, then Gemini
  //    · other text → Gemini first, then Upstage Solar
  const koreanHeavy = /[\uAC00-\uD7A3]/.test(userText) || lang === 'ko' || /기스|세차|층|기둥|번호|차량/.test(userText);
  const tryGemini = async (): Promise<AiResult | null> => {
    if (!env.GEMINI_API_KEY) return null;
    try {
      const parts: Array<{ text?: string; inline?: AiImageInput }> = [{ text: `${historyText}${userText}` }];
      if (image) parts.push({ inline: image });
      const out = await geminiGenerate(env, { system: sys, parts, json: true, maxTokens: 700, temperature: 0.2 });
      if (out?.text && out.text.trim().length > 1) {
        return resultOf(out.text, out.model, false, ctx, rrIntent);
      }
    } catch { /* try next model */ }
    return null;
  };
  const tryUpstage = async (): Promise<AiResult | null> => {
    if (!env.UPSTAGE_API_KEY || image) return null; // Solar is text-only; photos go to Gemini / Workers AI vision
    try {
      const out = await upstageGenerate(env, { system: sys, userText: `${historyText}${userText}`, json: true, maxTokens: 700, temperature: 0.2 });
      if (out?.text && out.text.trim().length > 1) {
        return resultOf(out.text, out.model, false, ctx, rrIntent);
      }
    } catch { /* try next model */ }
    return null;
  };
  const finish = (r: AiResult): AiResult => ({ ...r, reply: groundWorkerNextCar(r.reply, ctx, userText, lang) });
  const primaryOrder = image ? [tryGemini] : (koreanHeavy ? [tryUpstage, tryGemini] : [tryGemini, tryUpstage]);
  for (const attempt of primaryOrder) {
    const hit = await attempt();
    if (hit) return finish(hit);
  }

  // 2) Workers AI — vision model for image turns (llama-3.2-11b-vision), text model otherwise.
  if (env.AI) {
    try {
      if (image) {
        const dataUrl = `data:${image.mime || 'image/jpeg'};base64,${image.data}`;
        const MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
        const prompt = `${sys}\n\nUSER: ${historyText}${userText}`;
        let raw = '';
        const runV = async (input: unknown) => env.AI!.run(MODEL, input as any);
        try {
          raw = extractAiText(await runV({ messages: [{ role: 'user', content: prompt }], image: dataUrl, max_tokens: 900, temperature: 0.2 }));
        } catch (e: any) {
          if (/license|agree|terms/i.test(String(e?.message || e))) {
            try {
              await runV({ prompt: 'agree' });
              raw = extractAiText(await runV({ messages: [{ role: 'user', content: prompt }], image: dataUrl, max_tokens: 900, temperature: 0.2 }));
            } catch { /* keep empty */ }
          }
        }
        if (raw && raw.trim().length > 1) {
          return finish(resultOf(raw, 'workers-ai-vision', false, ctx, rrIntent));
        }
      } else {
        const model = env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
        const out = await env.AI.run(model, {
          messages: [{ role: 'system', content: sys }, { role: 'user', content: `${historyText}${userText}` }],
          max_tokens: 800,
          temperature: 0.2,
        });
        const raw = extractAiText(out);
        if (raw && raw.trim().length > 1) {
          return finish(resultOf(raw, 'workers-ai', false, ctx, rrIntent));
        }
      }
    } catch { /* fall back below */ }
  }
  return finish(localAiReply(ctx, userText, lang, opts));
}
