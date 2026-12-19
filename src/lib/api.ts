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
  form?: FormData;
  timeoutMs?: number;
}

export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const url = path.startsWith('/api') ? path : `/api${path}`;
  const headers: Record<string, string> = {};
  if (opts.token) headers['x-np-token'] = opts.token;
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
