import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, ClipboardCopy, Loader2, MessageCircle, Send, ShieldCheck, Smartphone, UserRound, Users, Zap } from 'lucide-react';
import { BrandMark, LangPill, Sheet, ThemeToggle } from '../components/ui';
import { LegalSheet, type LegalKind } from '../components/LegalSheet';
import { KakaoGlyph, TelegramGlyph } from './Landing';
import { useApp } from '../lib/store';
import { authConfigApi, googleAuthUrl, kakaoAuthUrl, telegramInitApi, telegramPollApi, type ServerAuthConfig } from '../lib/api';
import { useTheme } from '../lib/theme';
import { cls, copyText } from '../lib/utils';

const T = (lang: 'ko' | 'uz', ko: string, uz: string) => (lang === 'ko' ? ko : uz);

function GoogleIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-.9 8-2.8l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.4a7.2 7.2 0 0 1 0-4.7V6.6H1.3a12 12 0 0 0 0 10.8l4-3Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3c.9-2.8 3.6-4.8 6.7-4.8Z" />
    </svg>
  );
}

export function Auth({ onBack }: { onBack: () => void }) {
  const { t, lang, loginWithToken, startDemo, join, showToast } = useApp();
  const { theme } = useTheme();
  const [config, setConfig] = useState<ServerAuthConfig | null>(null);
  const [tgOpen, setTgOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState('');
  const [busy, setBusy] = useState<'demo-w' | 'demo-m' | 'join' | null>(null);
  const [joinErr, setJoinErr] = useState<string | null>(null);
  const [legal, setLegal] = useState<LegalKind | null>(null);

  useEffect(() => {
    authConfigApi().then(setConfig).catch(() => setConfig(null));
  }, []);

  // Return from Google / Kakao carries ?auth=... (the store boot handles the token, but a client-side
  // redirect back to / without reload is handled here too as a safety net).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const err = q.get('auth');
    if (err && err !== 'ok') showToast(t('auth.error'));
  }, [showToast, t]);

  const clickGoogle = () => {
    if (config && !config.google) { showToast(t('auth.config_missing')); return; }
    window.location.href = googleAuthUrl();
  };
  const clickKakao = () => {
    if (config && !config.kakao) { showToast(t('auth.config_missing')); return; }
    window.location.href = kakaoAuthUrl();
  };
  const demo = async (role: 'worker' | 'manager') => {
    setBusy(role === 'worker' ? 'demo-w' : 'demo-m');
    try { await startDemo(role); } catch (e: any) { showToast(e?.message || t('auth.error')); } finally { setBusy(null); }
  };
  const submitJoin = async () => {
    if (!joinCode.trim()) return;
    setBusy('join'); setJoinErr(null);
    try {
      const res = await join(joinCode, joinName.trim() || 'Ishchi');
      if (res === 'invalid') setJoinErr(t('onb.code_invalid'));
    } catch (e: any) {
      setJoinErr(e?.status === 404 ? t('onb.code_invalid') : (e?.message || t('auth.error')));
    } finally { setBusy(null); }
  };

  return (
    <div className="appframe" data-testid="auth-screen">
      <header className="glassbar sticky top-0 z-20 border-b px-4 pb-2.5 pt-3" style={{ paddingTop: 'max(env(safe-area-inset-top), 12px)' }}>
        <div className="mx-auto flex w-full max-w-xl items-center gap-2">
          <button type="button" onClick={onBack} data-testid="auth-back" aria-label={t('auth.back')} className="tap grid h-9 w-9 shrink-0 place-items-center rounded-full border border-hairline bg-card text-ink2">
            <ArrowLeft size={17} />
          </button>
          <div className="min-w-0 flex-1"><BrandMark size={30} /></div>
          <LangPill />
          <ThemeToggle />
        </div>
      </header>

      <main className="appscroll">
        <div className="mx-auto w-full max-w-md px-5 pb-10 pt-6">
          <div className="hero relative overflow-hidden p-5 text-center">
            <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden style={{ background: theme === 'dark' ? 'radial-gradient(320px 160px at 80% 0%, rgba(16,229,163,.18), transparent 70%), radial-gradient(260px 160px at 10% 100%, rgba(56,189,248,.16), transparent 70%)' : 'radial-gradient(320px 160px at 80% 0%, rgba(5,150,105,.12), transparent 70%), radial-gradient(260px 160px at 10% 100%, rgba(2,132,199,.12), transparent 70%)' }} />
            <div className="relative mx-auto mb-3 grid h-16 w-16 place-items-center rounded-[20px] bg-card shadow-pill">
              <img src="/icons/nightops-logo-256.png" alt="" className="h-14 w-14 rounded-[15px] object-cover" decoding="async" />
            </div>
            <h1 className="relative text-[24px] font-extrabold tracking-[-0.03em]">{t('auth.title')}</h1>
            <p className="t-secondary pretty relative mx-auto mt-1.5 max-w-[300px] text-ink2">{t('auth.sub')}</p>
          </div>

          {/* social sign-in */}
          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              data-testid="auth-google"
              onClick={clickGoogle}
              className="tap flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-btn border border-hairline bg-card px-5 text-[15.5px] font-bold text-ink shadow-[0_6px_18px_-12px_rgba(0,0,0,.4)]"
            >
              <GoogleIcon size={19} /> {t('auth.google')}
              {config && !config.google ? <span className="chip chip-grey ml-1 text-[10px]">!</span> : null}
            </button>
            <button
              type="button"
              data-testid="auth-kakao"
              onClick={clickKakao}
              className="tap flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-btn bg-[#FEE500] px-5 text-[15.5px] font-bold text-[#191600] shadow-[0_6px_18px_-12px_rgba(0,0,0,.4)]"
            >
              <KakaoGlyph size={20} /> {t('auth.kakao')}
              {config && !config.kakao ? <span className="chip bg-black/10 ml-1 text-[10px] text-[#5b5200]">!</span> : null}
            </button>
            <button
              type="button"
              data-testid="auth-telegram"
              onClick={() => setTgOpen(true)}
              className="tap flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-btn bg-[#1A75AD] px-5 text-[15.5px] font-bold text-white shadow-[0_6px_18px_-12px_rgba(0,0,0,.4)]"
            >
              <TelegramGlyph size={20} /> {t('auth.telegram')}
              {config && !config.telegram ? <span className="chip bg-black/15 ml-1 text-[10px] text-white">!</span> : null}
            </button>
          </div>

          <div className="my-5 flex items-center gap-3">
            <span className="hairline flex-1" />
            <span className="t-caption text-ink3">{t('auth.or')}</span>
            <span className="hairline flex-1" />
          </div>

          {/* 1-tap demo */}
          <div className="card p-3.5" data-testid="auth-demo-box">
            <div className="mb-2.5 flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-accentSoft text-accent"><Zap size={15} /></span>
              <div>
                <div className="text-[14px] font-extrabold">{t('auth.demo_badge')} · 1-tap</div>
                <div className="t-caption text-ink2">{t('auth.demo_sub')}</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="auth-demo-worker"
                disabled={!!busy}
                onClick={() => demo('worker')}
                className="tap flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-[14px] border border-accent/40 bg-accentSoft px-3 text-accent"
              >
                {busy === 'demo-w' ? <Loader2 size={18} className="animate-spin" /> : <Smartphone size={18} />}
                <span className="text-[12.5px] font-extrabold leading-tight">{t('auth.demo_worker')}</span>
              </button>
              <button
                type="button"
                data-testid="auth-demo-manager"
                disabled={!!busy}
                onClick={() => demo('manager')}
                className="tap flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-[14px] border border-route/40 bg-routeSoft px-3 text-route"
              >
                {busy === 'demo-m' ? <Loader2 size={18} className="animate-spin" /> : <Users size={18} />}
                <span className="text-[12.5px] font-extrabold leading-tight">{t('auth.demo_manager')}</span>
              </button>
            </div>
          </div>

          {/* invite-code join */}
          <div className="mt-3">
            <button type="button" data-testid="auth-invite-toggle" onClick={() => setCodeOpen((v) => !v)} className="btn-quiet w-full">
              <UserRound size={15} /> {t('auth.invite')}
            </button>
            <AnimatePresence initial={false}>
              {codeOpen && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                  <div className="card mt-2.5 space-y-2.5 p-3.5">
                    <input className="field" data-testid="auth-join-name" placeholder={t('onb.name_ph')} value={joinName} onChange={(e) => setJoinName(e.target.value)} maxLength={40} />
                    <input
                      className="field num text-center text-[20px] font-extrabold uppercase tracking-[0.22em]"
                      data-testid="auth-join-code"
                      placeholder={t('onb.code_ph')}
                      value={joinCode}
                      maxLength={8}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      onKeyDown={(e) => { if (e.key === 'Enter') void submitJoin(); }}
                    />
                    {joinErr && <p className="text-[13px] font-semibold text-bad">{joinErr}</p>}
                    <button type="button" data-testid="auth-join-submit" className="btn-primary" disabled={busy === 'join' || joinCode.trim().length < 4} onClick={submitJoin}>
                      {busy === 'join' ? t('common.loading') : t('onb.code_join')}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="mx-auto mt-6 max-w-[320px] text-center">
            <p className="t-caption flex items-start justify-center gap-1.5 text-ink3">
              <ShieldCheck size={13} className="mt-0.5 shrink-0" /> {t('auth.terms')}
            </p>
            <div className="mt-2 flex items-center justify-center gap-2 text-[11.5px] font-bold">
              <button type="button" data-testid="legal-link-privacy" onClick={() => setLegal('privacy')} className="tap text-accent underline decoration-accent/30 underline-offset-2">{T(lang, '개인정보처리방침', 'Maxfiylik siyosati')}</button>
              <span className="text-ink3">·</span>
              <button type="button" data-testid="legal-link-terms" onClick={() => setLegal('terms')} className="tap text-accent underline decoration-accent/30 underline-offset-2">{T(lang, '이용약관', 'Foydalanish shartlari')}</button>
            </div>
          </div>
        </div>
      </main>

      <TelegramLoginSheet open={tgOpen} onClose={() => setTgOpen(false)} onAuthed={async (token) => { setTgOpen(false); await loginWithToken(token); }} />
      <LegalSheet kind={legal} onClose={() => setLegal(null)} />
    </div>
  );
}

/** 1-tap native Telegram app sign-in: opens t.me/<bot>?start=login_<code> and polls until done. */
export function TelegramLoginSheet({ open, onClose, onAuthed }: { open: boolean; onClose: () => void; onAuthed: (token: string) => void | Promise<void> }) {
  const { t, showToast } = useApp();
  const [info, setInfo] = useState<{ code: string; deepLink: string; botUsername: string } | null>(null);
  const [status, setStatus] = useState<'loading' | 'waiting' | 'done' | 'expired' | 'unavailable'>('loading');
  const timerRef = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);

  const start = async () => {
    setStatus('loading'); setInfo(null);
    try {
      const r = await telegramInitApi();
      if (r.ok === false || !r.code || !r.deepLink) { setStatus('unavailable'); return; }
      setInfo({ code: r.code, deepLink: r.deepLink, botUsername: r.botUsername || 'nightops_uz_bot' });
      setStatus('waiting');
    } catch (e: any) {
      setStatus(e?.status === 503 ? 'unavailable' : 'expired');
    }
  };

  useEffect(() => {
    if (!open) return;
    void start();
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !info || status !== 'waiting') return;
    if (timerRef.current) window.clearInterval(timerRef.current);
    const started = Date.now();
    timerRef.current = window.setInterval(async () => {
      if (Date.now() - started > 10 * 60_000) { setStatus('expired'); return; }
      try {
        const res = await telegramPollApi(info.code);
        if (res.status === 'done' && res.token) {
          setStatus('done');
          if (timerRef.current) window.clearInterval(timerRef.current);
          await onAuthed(res.token);
        } else if (res.status === 'expired') {
          setStatus('expired');
        }
      } catch { /* keep polling */ }
    }, 2000);
    return () => { if (timerRef.current) window.clearInterval(timerRef.current); };
  }, [open, info, status, onAuthed]);

  return (
    <Sheet open={open} onClose={onClose} title={t('auth.telegram_title')}>
      <div data-testid="tg-login-sheet" className="text-center">
        <p className="t-secondary pretty mx-auto max-w-[320px] text-ink2">{t('auth.telegram_sub')}</p>

        {status === 'loading' && (
          <div className="mt-6 flex flex-col items-center gap-2 text-ink2"><Loader2 size={22} className="animate-spin" /><span className="t-caption">{t('common.loading')}</span></div>
        )}

        {status === 'unavailable' && (
          <div className="mt-5 rounded-2xl border border-bad/30 bg-badSoft p-3 text-[13px] font-semibold text-bad" data-testid="tg-login-unavailable">
            {t('tg.not_configured')}
          </div>
        )}

        {status === 'expired' && (
          <div className="mt-5 space-y-3">
            <p className="text-[13px] font-semibold text-bad">{t('auth.telegram_failed')}</p>
            <button type="button" className="btn-primary" onClick={start}>{t('auth.telegram_retry')}</button>
          </div>
        )}

        {info && status === 'waiting' && (
          <div className="mt-5 space-y-3">
            <a
              href={info.deepLink}
              target="_blank"
              rel="noreferrer"
              data-testid="tg-login-open"
              className="btn-primary"
              style={{ display: 'inline-flex' }}
            >
              <Send size={17} /> {t('auth.telegram_open')} · @{info.botUsername}
            </a>
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-hairline bg-card px-3 py-2.5">
              <code className="num min-w-0 flex-1 truncate text-left text-[12px] text-ink2" data-testid="tg-login-link">{info.deepLink}</code>
              <button
                type="button"
                className="btn-ghost shrink-0"
                onClick={async () => { await copyText(info.deepLink); setCopied(true); showToast(t('common.copied')); setTimeout(() => setCopied(false), 1500); }}
              >
                {copied ? <Check size={14} /> : <ClipboardCopy size={14} />}
              </button>
            </div>
            <div className="flex items-center justify-center gap-2 text-[13px] font-semibold text-route">
              <Loader2 size={15} className="animate-spin" /> {t('auth.telegram_waiting')}
            </div>
          </div>
        )}

        {status === 'done' && (
          <div className="mt-6 flex flex-col items-center gap-2 text-good">
            <Check size={26} /><span className="font-bold">{t('auth.telegram_done')}</span>
          </div>
        )}
      </div>
    </Sheet>
  );
}
