// Sign-up intent (role + optional invite code) kept across OAuth redirects.
// Stored in localStorage AND the `np_signup_role` cookie so a new user lands directly in
// their chosen Worker (Ishchi) or Manager (Menejer) setup after Google / KakaoTalk / Telegram.

export type SignupRole = 'worker' | 'manager';
export interface SignupPrefs { role: SignupRole; code: string; at: number }

const KEY = 'np.signup.v1';
const TTL_MS = 24 * 3600_000;

export function saveSignupPrefs(p: { role: SignupRole; code?: string }): void {
  if (p.role !== 'worker' && p.role !== 'manager') return;
  const code = String(p.code || '').trim().toUpperCase().slice(0, 8);
  try { localStorage.setItem(KEY, JSON.stringify({ role: p.role, code, at: Date.now() })); } catch { /* ignore */ }
  try {
    document.cookie = `np_signup_role=${p.role}; Path=/; Max-Age=86400; SameSite=Lax`;
    document.cookie = `np_signup_code=${encodeURIComponent(code)}; Path=/; Max-Age=86400; SameSite=Lax`;
  } catch { /* ignore */ }
}

export function readSignupPrefs(): SignupPrefs | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && (p.role === 'worker' || p.role === 'manager') && Date.now() - Number(p.at || 0) < TTL_MS) {
        return { role: p.role, code: String(p.code || ''), at: Number(p.at) };
      }
    }
  } catch { /* ignore */ }
  try {
    const m = document.cookie.match(/(?:^|; )np_signup_role=(worker|manager)/);
    if (m) {
      const cm = document.cookie.match(/(?:^|; )np_signup_code=([^;]*)/);
      return { role: m[1] as SignupRole, code: cm ? decodeURIComponent(cm[1]) : '', at: Date.now() };
    }
  } catch { /* ignore */ }
  return null;
}

export function clearSignupPrefs(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  try {
    document.cookie = 'np_signup_role=; Path=/; Max-Age=0; SameSite=Lax';
    document.cookie = 'np_signup_code=; Path=/; Max-Age=0; SameSite=Lax';
  } catch { /* ignore */ }
}
