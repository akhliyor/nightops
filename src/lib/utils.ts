export function uid(prefix = ''): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
    : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  return prefix ? `${prefix}_${rnd}` : rnd;
}

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

export function cls(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function fmtClock(ts: number | null | undefined): string {
  if (!ts) return '--:--';
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function fmtDateISO(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function fmtDateLocale(ts: number, lang: string): string {
  try {
    return new Date(ts).toLocaleDateString(lang === 'ko' ? 'ko-KR' : lang === 'ru' ? 'ru-RU' : lang === 'uz' ? 'uz-Latn-UZ' : 'en-US', {
      month: 'short', day: 'numeric', weekday: 'short',
    });
  } catch {
    return new Date(ts).toISOString().slice(0, 10);
  }
}

export function fmtDur(sec: number | null | undefined): string {
  if (!sec || sec < 0) return '—';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (m <= 0) return `${s}s`;
  return `${m}m ${pad2(s)}s`;
}

export function minutes(sec: number | null | undefined): string {
  if (!sec) return '0.0';
  return (sec / 60).toFixed(1);
}

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}

export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob(['\ufeff' + text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
}

export function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function statusColor(status: string): string {
  switch (status) {
    case 'done': return '#22C55E';
    case 'in_progress': return '#22D3EE';
    case 'issue': return '#FF5A5F';
    case 'cant_find': return '#FFB020';
    case 'skipped': return '#8FA2B7';
    default: return '#5B6B7F';
  }
}

export function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern);
  } catch { /* noop */ }
}

/** Company name that reads cleanly in the active language (demo workspace is localized). */
export function displayCompanyName(company: { name?: string | null; name_ko?: string | null; preset_key?: string | null } | null | undefined, lang: string): string {
  if (!company) return '—';
  const isDemo = company.preset_key === 'demo' || company.name === 'NightOps Demo Crew' || company.name_ko === 'NightOps 데모팀';
  if (isDemo) return lang === 'uz' ? 'NightOps demo jamoasi' : 'NightOps 데모팀';
  return lang === 'uz' ? (company.name || company.name_ko || '—') : (company.name_ko || company.name || '—');
}

/** Session name that never leaks the other language's demo seed word (작업자 / 팀장님). */
export function displaySessionName(name: string | null | undefined, isDemo: boolean, lang: string): string {
  const n = (name || '').trim();
  if (!isDemo) return n || '—';
  if (n === '작업자' || n === 'Ishchi') return lang === 'uz' ? 'Ishchi' : '작업자';
  if (n === '팀장님' || n === 'Menejer') return lang === 'uz' ? 'Menejer' : '팀장님';
  return n || '—';
}
