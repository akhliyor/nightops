export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface ApiOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  authToken?: string | null;
  form?: FormData;
  timeoutMs?: number;
}

export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const url = path.startsWith('/api') ? path : `/api${path}`;
  const headers: Record<string, string> = {};
  if (opts.token) headers['x-np-token'] = opts.token;
  if (opts.authToken) headers['Authorization'] = `Bearer ${opts.authToken}`;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20000);
  try {
    const res = await fetch(url, {
      method: opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET'),
      headers,
      body: opts.form ? opts.form : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok) {
      throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.code);
    }
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

export interface OnboardPayload {
  role: 'manager' | 'worker';
  name: string;
  lang: string;
  demo?: boolean;
  auth_token?: string;
  company: { presetKey?: string; name?: string };
  building: { slug?: string; name?: string; levels?: number };
}

export async function onboardApi(payload: OnboardPayload): Promise<any> {
  return api('/onboard', { method: 'POST', body: payload });
}

export async function joinApi(code: string, name: string, lang: string): Promise<any> {
  return api('/join', { method: 'POST', body: { code, name, lang } });
}

export async function stateApi(token: string): Promise<any> {
  return api('/state', { token });
}

export async function syncApi(token: string, ops: unknown[]): Promise<any> {
  return api('/sync', { method: 'POST', token, body: { ops } });
}

export async function translateApi(token: string, texts: string[], target: string): Promise<{ translations: Array<{ source: string; text: string; engine: string; covered?: boolean }> }> {
  return api('/translate', { method: 'POST', token, body: { texts, target } });
}

export async function liveApi(token: string, shiftId: string): Promise<any> {
  return api(`/live?shift_id=${encodeURIComponent(shiftId)}`, { token });
}

export async function photoUploadApi(token: string, form: FormData): Promise<any> {
  return api('/photos', { method: 'POST', token, form });
}

export async function buildingCreateApi(token: string, body: { name: string; levels: number }): Promise<any> {
  return api('/buildings', { method: 'POST', token, body });
}

export async function switchBuildingApi(token: string, buildingId: string): Promise<any> {
  return api('/session/building', { method: 'POST', token, body: { building_id: buildingId } });
}

export async function rotateInviteApi(token: string): Promise<any> {
  return api('/invites/rotate', { method: 'POST', token, body: {} });
}

export async function closeShiftApi(token: string, shiftId: string): Promise<any> {
  return api('/shift/close', { method: 'POST', token, body: { shift_id: shiftId } });
}

export async function replyApi(token: string, jobId: string, reply: string): Promise<any> {
  return api(`/jobs/${encodeURIComponent(jobId)}/reply`, { method: 'POST', token, body: { reply } });
}

export async function teamApi(token: string): Promise<any> {
  return api('/team', { token });
}

/* ── v2: incremental merge ── */
export async function mergeApi(token: string, shiftId: string, body: { text: string; worker_session_id?: string | null }): Promise<any> {
  return api(`/shifts/${encodeURIComponent(shiftId)}/merge`, { method: 'POST', token, body });
}

/* ── v2: in-app messages ── */
export async function messagesApi(token: string, shiftId?: string): Promise<any> {
  return api(`/messages${shiftId ? `?shift_id=${encodeURIComponent(shiftId)}` : ''}`, { token });
}

export async function sendMessageApi(token: string, body: { text: string; shift_id?: string; to_session_id?: string | null; job_id?: string | null; kind?: string }): Promise<any> {
  return api('/messages', { method: 'POST', token, body });
}

export async function telegramLinkApi(token: string): Promise<{ ok: boolean; deepLink: string; botUsername: string; linked: boolean }> {
  return api('/telegram/link', { method: 'POST', token, body: {} });
}

/* ── v2: auth ── */
export interface ServerAuthConfig {
  google: boolean;
  kakao: boolean;
  telegram: boolean;
  telegramBotUsername: string;
  email?: boolean;
  demo: boolean;
  version: string;
}

export async function authConfigApi(): Promise<ServerAuthConfig> {
  return api('/auth/config');
}

export async function authMeApi(authToken: string): Promise<{ ok: boolean; user: any; state: any | null }> {
  return api('/auth/me', { authToken });
}

export async function authLogoutApi(authToken: string): Promise<any> {
  return api('/auth/logout', { method: 'POST', authToken, body: {} });
}

export async function deleteAccountApi(authToken: string, confirm: string): Promise<{ ok: boolean; deleted: boolean }> {
  return api('/auth/account', { method: 'DELETE', authToken, body: { confirm } });
}

export async function telegramInitApi(role?: 'worker' | 'manager'): Promise<{ ok: boolean; code?: string; deepLink?: string; botUsername?: string; expiresInMs?: number }> {
  return api('/auth/telegram-init', { method: 'POST', body: role ? { role } : {} });
}

export async function telegramPollApi(code: string): Promise<{ ok: boolean; status: 'pending' | 'expired' | 'done'; token?: string; user?: any; state?: any; signup_role?: string }> {
  return api(`/auth/telegram-poll?code=${encodeURIComponent(code)}`);
}

export function googleAuthUrl(role?: 'worker' | 'manager'): string {
  return `/api/auth/google?from=${encodeURIComponent(window.location.origin)}${role ? `&role=${role}` : ''}`;
}

export function kakaoAuthUrl(role?: 'worker' | 'manager'): string {
  return `/api/auth/kakao?from=${encodeURIComponent(window.location.origin)}${role ? `&role=${role}` : ''}`;
}

/* ── v3: unified accounts, attendance, reports, AI ── */
export interface UserIdentitiesResponse {
  ok: boolean; identities: Array<{ provider: string; email?: string | null; display_name?: string | null; created_at?: number }>;
  providers: { google: boolean; kakao: boolean; telegram: boolean; email?: boolean };
}

/* ── v3.0.13: 6-digit Email sign-in + account linking ── */
export async function emailStartApi(email: string): Promise<{ ok: boolean; ttlMinutes?: number; via?: string }> {
  return api('/auth/email/start', { method: 'POST', body: { email } });
}

export async function emailVerifyApi(email: string, code: string, name?: string): Promise<{ ok: boolean; token?: string; user?: any; state?: any | null }> {
  return api('/auth/email/verify', { method: 'POST', body: { email, code, name } });
}

export async function linkEmailStartApi(authToken: string, email: string): Promise<{ ok: boolean; already_linked?: boolean; email?: string; identities?: any[] }> {
  return api('/auth/link/email/start', { method: 'POST', authToken, body: { email } });
}

export async function linkEmailVerifyApi(authToken: string, email: string, code: string): Promise<{ ok: boolean; email?: string; user?: any; identities?: any[] }> {
  return api('/auth/link/email/verify', { method: 'POST', authToken, body: { email, code } });
}

export async function telegramOpenApi(token: string): Promise<{ ok: boolean; token: string; user: any; state: any | null }> {
  return api('/auth/telegram-open', { method: 'POST', body: { token } });
}

export async function telegramOpenLinkApi(authToken: string): Promise<{ ok: boolean; url: string; expiresInMs?: number }> {
  return api('/auth/telegram-open-link', { method: 'POST', authToken, body: {} });
}

export async function identitiesApi(authToken: string): Promise<UserIdentitiesResponse> {
  return api('/auth/identities', { authToken });
}

export async function linkStartApi(authToken: string, provider: 'google' | 'kakao' | 'telegram'): Promise<{ ok: boolean; provider: string; url?: string; code?: string; deepLink?: string; botUsername?: string; already_linked?: boolean }> {
  return api('/auth/link/start', { method: 'POST', authToken, body: { provider } });
}

export async function attendanceApi(token: string, body: { session_id: string; date?: string; status: 'present' | 'sick' | 'absent'; note?: string }): Promise<any> {
  return api('/attendance', { method: 'POST', token, body });
}

export async function teamSettingsApi(token: string, body: { monthly_rate?: number; daily_rate?: number }): Promise<any> {
  return api('/team/settings', { method: 'POST', token, body });
}

export async function shareBonusApi(token: string): Promise<{ ok: boolean; newly_granted: boolean; bonus_slots: number; max_workers: number; worker_count: number }> {
  return api('/team/share-bonus', { method: 'POST', token, body: {} });
}

export interface AiVehicleInfo { plate: string; model: string; color: string; size_class: 'small' | 'sedan' | 'suv'; notes: string }
export interface AiCarInfo { floor: string | null; pillar: string | null; plate: string | null; model_text: string | null; tags: string[]; note_original: string | null }
export interface AiCarInput { floor: string | null; pillar: string | null; plate: string | null; model_text?: string | null; tags: string[]; note_original?: string | null }
export type AiChatAction =
  | { type: 'reroute'; floor: string; pillar: string; applied?: boolean; moved?: number; reason?: string | null }
  | { type: 'save_car'; vehicle: AiVehicleInfo | null; car: AiCarInfo; applied?: boolean }
  | { type: 'add_cars'; cars: AiCarInput[] }
  | { type: 'update_job'; job_id: string | null; match: { plate?: string | null; pillar?: string | null; floor?: string | null }; patch: Record<string, unknown> }
  | { type: 'complete_job'; job_id: string | null; match: { plate?: string | null; pillar?: string | null; floor?: string | null } }
  | { type: 'delete_job'; job_id: string | null; match: { plate?: string | null; pillar?: string | null; floor?: string | null } }
  | { type: 'set_shift'; date?: string | null; starts_at?: string | null; ends_at?: string | null; status?: string | null }
  | null;

/** Result of an action the server executed against D1 (v3.0.14). */
export interface AiActionOutcome {
  type: string; ok: boolean; reason?: string; added_count?: number; skipped?: number; total?: number; done?: number; remaining?: number;
  added?: Array<{ id: string; floor: string; pillar: string; plate: string | null }>; job_id?: string; label?: string; status?: string;
  date?: string; starts_at?: string; ends_at?: string; moved?: number; applied?: boolean; match?: unknown;
}

export async function aiChatApi(token: string, body: { message: string; lang: string; role: string; conversation_id?: string | null; image_data?: string; image_mime?: string }): Promise<{ ok: boolean; reply: string; action: AiChatAction; actions?: AiActionOutcome[]; changed?: boolean; model: string; fallback?: boolean; conversation_id?: string; has_image?: boolean }> {
  return api('/ai/chat', { method: 'POST', token, body, timeoutMs: 60000 });
}

/** Recover a chat turn whose response was lost on the phone (server saved it anyway) — v3.0.14. */
export async function aiConversationMessagesApi(token: string, id: string): Promise<{ ok: boolean; conversation: AiConversationRow; messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; created_at: number }> }> {
  return api(`/ai/conversations/${encodeURIComponent(id)}`, { token });
}

export interface AiConversationRow { id: string; title: string; role: string; created_at: number; updated_at: number }
export async function aiConversationsApi(token: string, role: string): Promise<{ ok: boolean; conversations: AiConversationRow[] }> {
  return api(`/ai/conversations?role=${encodeURIComponent(role)}`, { token });
}
export async function aiConversationApi(token: string, id: string): Promise<{ ok: boolean; conversation: AiConversationRow; messages: Array<{ id: string; role: 'user' | 'assistant'; content: string; created_at: number }> }> {
  return api(`/ai/conversations/${encodeURIComponent(id)}`, { token });
}
export async function aiConversationDeleteApi(token: string, id: string, role: string): Promise<{ ok: boolean; deleted: string }> {
  return api(`/ai/conversations/${encodeURIComponent(id)}?role=${encodeURIComponent(role)}`, { method: 'DELETE', token });
}

/** Calendar sync URLs (.ics download + webcal subscription) for the signed-in session. */
export function calendarUrls(token: string, lang: string): { ics: string; webcal: string } {
  const q = `token=${encodeURIComponent(token)}&lang=${lang === 'ko' ? 'ko' : 'uz'}`;
  return {
    ics: `/api/calendar.ics?${q}`,
    webcal: `webcal://nightops.useclasspilot.com/api/calendar.ics?${q}`,
  };
}

export function reportUrl(token: string, kind: 'daily' | 'weekly' | 'monthly', ext: 'xlsx' | 'hwpx' | 'html' | 'pdf', period: string, autoprint = false, lang: string = 'uz'): string {
  const q = kind === 'daily' ? `date=${encodeURIComponent(period)}` : kind === 'weekly' ? `week=${encodeURIComponent(period)}` : `month=${encodeURIComponent(period)}`;
  return `/api/reports/${kind}.${ext}?token=${encodeURIComponent(token)}&${q}&lang=${lang === 'ko' ? 'ko' : 'uz'}${autoprint ? '&autoprint=1' : ''}`;
}

export async function aiExtractApi(token: string, form: FormData): Promise<{
  ok: boolean; source: string; cars: Array<{ floor: string; pillar: string; plate: string | null; model_text?: string | null; tags?: string[]; note_original?: string | null }>;
  preview?: string; message?: string;
}> {
  return api('/ai/extract', { method: 'POST', token, form, timeoutMs: 45000 });
}

export async function managerInviteApi(token: string): Promise<{ ok: boolean; code: string; link: string; bonus_slots?: number; max_workers?: number }> {
  return api('/invites/manager', { method: 'POST', token, body: {} });
}
