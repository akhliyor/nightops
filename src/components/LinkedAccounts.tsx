import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Link2, Mail, Send } from 'lucide-react';
import { useApp } from '../lib/store';
import { identitiesApi, linkEmailStartApi, linkEmailVerifyApi, linkStartApi, telegramPollApi } from '../lib/api';
import { copyText } from '../lib/utils';
import { Sheet } from './ui';

type ProviderKey = 'google' | 'kakao' | 'telegram';
const PROVIDERS: Array<{ key: ProviderKey; label: string; short_ko: string; short_uz: string; sub_ko: string; sub_uz: string; color: string; glyph: string }> = [
  { key: 'google', label: 'Google', short_ko: 'Google', short_uz: 'Google', sub_ko: '이메일 자동 연결', sub_uz: 'Email avtomatik', color: '#4285F4', glyph: 'G' },
  { key: 'kakao', label: 'KakaoTalk', short_ko: '카카오', short_uz: 'Kakao', sub_ko: '카카오 계정', sub_uz: 'Kakao hisobi', color: '#FEE500', glyph: 'K' },
  { key: 'telegram', label: 'Telegram', short_ko: 'Telegram', short_uz: 'Telegram', sub_ko: '1탭 봇 연결', sub_uz: '1 bosish bot', color: '#229ED9', glyph: 'T' },
];

/** Synthetic placeholder addresses (kakao_123@login.nightops.app) are internal keys — never show them in the UI. */
const PLACEHOLDER_EMAIL_SUFFIX = '@login.nightops.app';
const realEmail = (e?: string | null): string | null => (e && !String(e).includes(PLACEHOLDER_EMAIL_SUFFIX) ? String(e) : null);
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

/** Linked Accounts (Email / Google / KakaoTalk / Telegram) — one person, one NightOps account. */
export function LinkedAccounts() {
  const { t, lang, authToken, authUser, refreshAuthUser, showToast } = useApp();
  const [identities, setIdentities] = useState<Array<{ provider: string; email?: string | null }>>(authUser?.identities || []);
  const [busy, setBusy] = useState<ProviderKey | null>(null);
  const [tgLink, setTgLink] = useState<{ deepLink: string; botUsername: string; code: string } | null>(null);
  const pollRef = useRef<number | null>(null);

  // v3.0.13 — Email link flow (6-digit code sent by Brevo)
  const [emailOpen, setEmailOpen] = useState(false);
  const [emailAddr, setEmailAddr] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [emailStage, setEmailStage] = useState<'input' | 'code'>('input');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailErr, setEmailErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!authToken) return;
    try {
      const res = await identitiesApi(authToken);
      if (Array.isArray(res?.identities)) setIdentities(res.identities);
    } catch { /* ignore */ }
  }, [authToken]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (Array.isArray(authUser?.identities)) setIdentities(authUser!.identities!);
  }, [authUser]);

  useEffect(() => () => { if (pollRef.current) window.clearInterval(pollRef.current); }, []);

  const startLink = async (provider: ProviderKey) => {
    if (!authToken || busy) return;
    setBusy(provider);
    try {
      const res = await linkStartApi(authToken, provider);
      if (res.already_linked) { showToast(t('me.link_success')); await refreshAuthUser(); await load(); return; }
      if (provider === 'telegram' && res.code && res.deepLink) {
        setTgLink({ deepLink: res.deepLink, botUsername: res.botUsername || 'nightops_uz_bot', code: res.code });
        // Poll for completion of the bot /start link
        if (pollRef.current) window.clearInterval(pollRef.current);
        pollRef.current = window.setInterval(async () => {
          try {
            const r = await telegramPollApi(res.code!);
            if (r.status === 'done') {
              if (pollRef.current) window.clearInterval(pollRef.current);
              setTgLink(null);
              showToast(t('me.link_success'));
              await refreshAuthUser();
              await load();
            } else if (r.status === 'expired') {
              if (pollRef.current) window.clearInterval(pollRef.current);
              setTgLink(null);
            }
          } catch { /* keep polling */ }
        }, 2500);
        return;
      }
      if (res.url) { window.location.href = res.url; return; }
    } catch (e: any) {
      showToast(e?.message || t('auth.error'));
    } finally {
      setBusy(null);
    }
  };

  const closeEmailSheet = () => {
    if (emailBusy) return;
    setEmailOpen(false); setEmailAddr(''); setEmailCode(''); setEmailStage('input'); setEmailErr(null);
  };

  const emailErrText = (e: any): string => {
    const status = Number(e?.status || 0);
    if (status === 409 || e?.code === 'email_taken') return t('me.email_taken');
    if (status === 401) return t('me.email_wrong');
    if (status === 429) return t('me.email_rate');
    if (status === 503 || e?.code === 'mail_not_configured') return t('auth.email_not_configured');
    if (status === 400 && e?.code === 'bad_email') return t('auth.email_bad');
    return e?.message || t('me.email_verify_err');
  };

  const sendEmailCode = async () => {
    if (!authToken || emailBusy) return;
    const addr = emailAddr.trim().toLowerCase();
    if (!EMAIL_RE.test(addr)) { setEmailErr(t('auth.email_bad')); return; }
    setEmailBusy(true); setEmailErr(null);
    try {
      const res = await linkEmailStartApi(authToken, addr);
      if (res.already_linked) {
        await refreshAuthUser(); await load();
        showToast(t('me.link_success'));
        setEmailOpen(false); setEmailAddr(''); setEmailStage('input');
        return;
      }
      setEmailAddr(addr);
      setEmailStage('code');
      showToast(t('me.email_sent', { email: addr }));
    } catch (e: any) {
      setEmailErr(emailErrText(e));
    } finally { setEmailBusy(false); }
  };

  const verifyEmailCode = async () => {
    if (!authToken || emailBusy) return;
    const code = emailCode.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) { setEmailErr(t('me.email_wrong')); return; }
    setEmailBusy(true); setEmailErr(null);
    try {
      const res = await linkEmailVerifyApi(authToken, emailAddr.trim().toLowerCase(), code);
      if (res.identities) setIdentities(res.identities);
      await refreshAuthUser();
      await load();
      showToast(t('me.link_success'));
      setEmailOpen(false); setEmailAddr(''); setEmailCode(''); setEmailStage('input');
    } catch (e: any) {
      setEmailErr(emailErrText(e));
    } finally { setEmailBusy(false); }
  };

  if (!authToken) {
    return (
      <div className="card mb-3 p-4" data-testid="linked-accounts">
        <div className="inline-flex items-center gap-1.5 text-[14px] font-bold"><Link2 size={14} className="text-route" /> {t('me.linked_accounts')}</div>
        <p className="t-caption mt-1.5 text-ink2">{t('me.link_demo_note')}</p>
      </div>
    );
  }

  const emailIdentity = realEmail(identities.find((x) => x.provider === 'email')?.email);
  const accountEmail = realEmail(authUser?.email);
  const emailConnected = Boolean(emailIdentity || accountEmail);
  const shownEmail = emailIdentity || accountEmail;

  return (
    <div className="card mb-3 p-4" data-testid="linked-accounts">
      <div className="inline-flex items-center gap-1.5 text-[14px] font-bold"><Link2 size={14} className="text-route" /> {t('me.linked_accounts')}</div>
      <p className="t-caption mb-3 mt-1 text-ink2">{t('me.linked_sub')}</p>
      <div className="space-y-2">
        {/* Email — verified 6-digit code linking (v3.0.13) */}
        <div className="flex items-center gap-3 rounded-[14px] border border-hairline bg-inset px-3 py-2.5" data-testid="identity-row-email">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-accentSoft text-accent"><Mail size={16} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[14px] font-bold">{t('me.email')}</span>
              {emailConnected ? (
                <span className="chip chip-good px-1.5 py-0 text-[10px]" data-testid="identity-status-email"><Check size={12} /> {t('me.connected')}</span>
              ) : (
                <span className="chip chip-grey px-1.5 py-0 text-[10px]" data-testid="identity-status-email">{t('me.not_connected')}</span>
              )}
            </div>
            <div className="t-caption truncate text-ink3">{shownEmail ? `${shownEmail} · ${t('me.email_sub')}` : t('me.email_missing')}</div>
          </div>
          {emailConnected ? null : (
            <button
              type="button"
              className="btn-quiet !min-h-[38px] shrink-0 !px-3 text-[12px]"
              data-testid="link-email"
              onClick={() => { setEmailOpen(true); setEmailStage('input'); setEmailErr(null); }}
            >
              {t('me.link')}
            </button>
          )}
        </div>
        {PROVIDERS.map((pr) => {
          const id = identities.find((x) => x.provider === pr.key);
          const connected = !!id;
          return (
            <div key={pr.key} className="flex items-center gap-3 rounded-[14px] border border-hairline bg-inset px-3 py-2.5" data-testid={`identity-row-${pr.key}`}>
              <span
                className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-[15px] font-bold"
                style={pr.key === 'kakao' ? { background: pr.color, color: '#191600' } : { background: pr.color, color: '#fff' }}
              >{pr.glyph}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[14px] font-bold">{pr.label}</span>
                  {connected ? (
                    <span className="chip chip-good px-1.5 py-0 text-[10px]" data-testid={`identity-status-${pr.key}`}><Check size={12} /> {t('me.connected')}</span>
                  ) : (
                    <span className="chip chip-grey px-1.5 py-0 text-[10px]" data-testid={`identity-status-${pr.key}`}>{t('me.not_connected')}</span>
                  )}
                </div>
                <div className="t-caption truncate text-ink3">
                  {connected
                    ? (realEmail(id?.email) || t('me.provider_connected', { provider: lang === 'ko' ? pr.short_ko : pr.short_uz }))
                    : (lang === 'ko' ? pr.sub_ko : pr.sub_uz)}
                </div>
              </div>
              {connected ? null : (
                <button
                  type="button"
                  className="btn-quiet !min-h-[38px] shrink-0 !px-3 text-[12px]"
                  data-testid={`link-${pr.key}`}
                  disabled={busy === pr.key}
                  onClick={() => void startLink(pr.key)}
                >
                  {busy === pr.key ? t('me.linking') : t('me.link')}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {tgLink && (
        <div className="mt-3 rounded-[14px] border border-route/35 bg-routeSoft p-3" data-testid="tg-link-pending">
          <div className="text-[12.5px] font-bold text-route">{t('me.link_telegram_hint', { bot: tgLink.botUsername })}</div>
          <div className="t-caption mt-1 text-ink2">{t('me.link_waiting')}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <a href={tgLink.deepLink} target="_blank" rel="noreferrer" className="btn-primary !min-h-[42px] !w-auto !px-4 !text-[13px]" data-testid="link-telegram-open">
              <Send size={14} /> {t('me.link_telegram_open')}
            </a>
            <button type="button" className="btn-quiet !min-h-[42px] text-[13px]" onClick={async () => { await copyText(tgLink.deepLink); showToast(t('common.copied')); }}>
              <Copy size={12} /> {t('me.link_copy')}
            </button>
          </div>
        </div>
      )}

      <Sheet open={emailOpen} onClose={closeEmailSheet} title={t('me.email_link_title')}>
        <div data-testid="email-link-sheet">
          <p className="t-caption mb-3 text-ink2">{t('me.email_link_sub')}</p>
          {emailStage === 'input' ? (
            <>
              <label className="label" htmlFor="email-link-input">{t('me.email')}</label>
              <input
                id="email-link-input"
                data-testid="email-link-input"
                className="field mb-1"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder={t('me.email_link_ph')}
                value={emailAddr}
                onChange={(e) => { setEmailAddr(e.target.value); setEmailErr(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') void sendEmailCode(); }}
              />
            </>
          ) : (
            <>
              <div className="mb-2 rounded-[14px] border border-accent/30 bg-accentSoft px-3 py-2 text-[13px] font-semibold text-accent" data-testid="email-link-sent">
                {t('me.email_sent', { email: emailAddr })}
              </div>
              <label className="label" htmlFor="email-link-code">{t('me.email_code_ph')}</label>
              <input
                id="email-link-code"
                data-testid="email-link-code"
                className="field num mb-1 text-center text-[22px] font-bold tracking-[0.25em]"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                maxLength={6}
                value={emailCode}
                onChange={(e) => { setEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setEmailErr(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') void verifyEmailCode(); }}
              />
            </>
          )}
          {emailErr && <p className="mt-1 text-[12.5px] font-semibold text-bad" data-testid="email-link-error">{emailErr}</p>}
          <div className="mt-3 space-y-2">
            {emailStage === 'input' ? (
              <button type="button" className="btn-primary w-full" data-testid="email-link-send" disabled={emailBusy || !emailAddr.trim()} onClick={() => void sendEmailCode()}>
                {emailBusy ? t('common.loading') : t('me.email_link_send')}
              </button>
            ) : (
              <>
                <button type="button" className="btn-primary w-full" data-testid="email-link-verify" disabled={emailBusy || emailCode.length !== 6} onClick={() => void verifyEmailCode()}>
                  {emailBusy ? t('common.loading') : t('me.email_link_verify')}
                </button>
                <div className="flex gap-2">
                  <button type="button" className="btn-quiet flex-1 text-[12.5px]" data-testid="email-link-resend" disabled={emailBusy} onClick={() => void sendEmailCode()}>
                    {t('me.email_resend')}
                  </button>
                  <button type="button" className="btn-quiet flex-1 text-[12.5px]" data-testid="email-link-change" disabled={emailBusy} onClick={() => { setEmailStage('input'); setEmailCode(''); setEmailErr(null); }}>
                    {t('me.email_change')}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </Sheet>
    </div>
  );
}
