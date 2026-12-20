import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Link2, Mail, Send } from 'lucide-react';
import { useApp } from '../lib/store';
import { identitiesApi, linkStartApi, telegramPollApi } from '../lib/api';
import { copyText } from '../lib/utils';

type ProviderKey = 'google' | 'kakao' | 'telegram';
const PROVIDERS: Array<{ key: ProviderKey; label: string; short_ko: string; short_uz: string; sub_ko: string; sub_uz: string; color: string; glyph: string }> = [
  { key: 'google', label: 'Google', short_ko: 'Google', short_uz: 'Google', sub_ko: '이메일 자동 연결', sub_uz: 'Email avtomatik', color: '#4285F4', glyph: 'G' },
  { key: 'kakao', label: 'KakaoTalk', short_ko: '카카오', short_uz: 'Kakao', sub_ko: '카카오 계정', sub_uz: 'Kakao hisobi', color: '#FEE500', glyph: 'K' },
  { key: 'telegram', label: 'Telegram', short_ko: 'Telegram', short_uz: 'Telegram', sub_ko: '1탭 봇 연결', sub_uz: '1 bosish bot', color: '#229ED9', glyph: 'T' },
];

/** Synthetic placeholder addresses (kakao_123@login.nightops.app) are internal keys — never show them in the UI. */
const PLACEHOLDER_EMAIL_SUFFIX = '@login.nightops.app';
const realEmail = (e?: string | null): string | null => (e && !String(e).includes(PLACEHOLDER_EMAIL_SUFFIX) ? String(e) : null);

/** Linked Accounts (Google / KakaoTalk / Telegram) — one person, one NightOps account. */
export function LinkedAccounts() {
  const { t, lang, authToken, authUser, refreshAuthUser, showToast } = useApp();
  const [identities, setIdentities] = useState<Array<{ provider: string; email?: string | null }>>(authUser?.identities || []);
  const [busy, setBusy] = useState<ProviderKey | null>(null);
  const [tgLink, setTgLink] = useState<{ deepLink: string; botUsername: string; code: string } | null>(null);
  const pollRef = useRef<number | null>(null);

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

  if (!authToken) {
    return (
      <div className="card mb-3 p-4" data-testid="linked-accounts">
        <div className="inline-flex items-center gap-1.5 text-[14px] font-bold"><Link2 size={14} className="text-route" /> {t('me.linked_accounts')}</div>
        <p className="t-caption mt-1.5 text-ink2">{t('me.link_demo_note')}</p>
      </div>
    );
  }

  return (
    <div className="card mb-3 p-4" data-testid="linked-accounts">
      <div className="inline-flex items-center gap-1.5 text-[14px] font-bold"><Link2 size={14} className="text-route" /> {t('me.linked_accounts')}</div>
      <p className="t-caption mb-3 mt-1 text-ink2">{t('me.linked_sub')}</p>
      <div className="space-y-2">
        {/* Email — the account's own address (one person = one account, matched across providers) */}
        <div className="flex items-center gap-3 rounded-[14px] border border-hairline bg-inset px-3 py-2.5" data-testid="identity-row-email">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-accentSoft text-accent"><Mail size={16} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[14px] font-bold">{t('me.email')}</span>
              {realEmail(authUser?.email) ? (
                <span className="chip chip-good px-1.5 py-0 text-[10px]" data-testid="identity-status-email"><Check size={12} /> {t('me.connected')}</span>
              ) : (
                <span className="chip chip-grey px-1.5 py-0 text-[10px]" data-testid="identity-status-email">{t('me.not_connected')}</span>
              )}
            </div>
            <div className="t-caption truncate text-ink3">{realEmail(authUser?.email) || t('me.email_missing')} · {t('me.email_sub')}</div>
          </div>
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
    </div>
  );
}
