import React, { useMemo, useState } from 'react';
import { Check, LogOut, MessageCircle, Moon, RefreshCw, Send, Smartphone, Sun, UserRound } from 'lucide-react';
import { useApp } from '../../lib/store';
// Motion respects prefers-reduced-motion (global rule in styles.css).
import { LangSwitch, Sheet } from '../../components/ui';
import { LinkedAccounts } from '../../components/LinkedAccounts';
import { DeleteAccountCard } from '../../components/DeleteAccountCard';
import { HolidayCalendar } from '../../components/HolidayCalendar';
import { telegramLinkApi } from '../../lib/api';
import { useTheme } from '../../lib/theme';
import { copyText, displayCompanyName, displaySessionName, fmtClock, minutes } from '../../lib/utils';

export function MeTab() {
  const app = useApp();
  const { t, lang, session, authUser, company, building, shift, jobs, online, queueCount, syncing, lastSync, viewRole, setViewRole, syncNow, showToast, leaveAll, logoutAuth, pendingPhotos } = app;
  const { theme, toggle } = useTheme();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [tgLink, setTgLink] = useState<{ deepLink: string; botUsername: string; linked: boolean } | null>(null);
  const [tgBusy, setTgBusy] = useState(false);

  const stats = useMemo(() => {
    const done = jobs.filter((j) => j.status === 'done');
    const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
    const avg = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
    const totalSec = durs.reduce((a, b) => a + b, 0);
    return { done: done.length, total: jobs.length, avg, totalSec, issues: jobs.filter((j) => j.status === 'issue').length };
  }, [jobs]);

  const startTelegramLink = async () => {
    if (!session) return;
    setTgBusy(true);
    try {
      const res = await telegramLinkApi(session.token);
      setTgLink(res);
    } catch (e: any) {
      showToast(e?.status === 503 ? t('tg.not_configured') : (e?.message || t('auth.error')));
    } finally { setTgBusy(false); }
  };

  if (!session) return null;

  const myName = displaySessionName(session.name, !!session.demo, lang);
  const companyName = displayCompanyName(company, lang);
  const roleLabel = viewRole === 'manager' ? t('team.manager') : t('team.worker');

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-8 pt-3">
      <h1 className="mb-3 text-[22px] font-bold tracking-[-0.03em]">{t('me.title')}</h1>

      <div className="card mb-5 p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-[18px] bg-accentSoft text-[22px] font-bold text-accent">
            {(myName || 'N').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[18px] font-bold">{myName}</div>
            <div className="t-caption truncate text-ink2">{companyName} · {building?.name_ko || building?.name || '—'}</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <span className="chip bg-accentSoft text-accent">{roleLabel}</span>
              {session.demo ? <span className="chip bg-routeSoft text-route">{t('me.demo_session')}</span> : null}
              {authUser ? <span className="chip chip-grey"><UserRound size={12} /> {authUser.via}</span> : null}
            </div>
          </div>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="card-inset p-3.5"><div className="t-micro text-ink3">{t('me.cars_tonight')}</div><div className="num mt-1 text-2xl font-bold" data-testid="me-done">{stats.done}<span className="text-[14px] font-bold text-ink3"> / {stats.total}</span></div></div>
        <div className="card-inset p-3.5"><div className="t-micro text-ink3">{t('me.min_per_car')}</div><div className="num mt-1 text-2xl font-bold">{stats.avg ? minutes(stats.avg) : '—'}<span className="text-[12px] font-bold text-ink3"> {t('common.min')}</span></div></div>
        <div className="card-inset p-3.5"><div className="t-micro text-ink3">{t('me.total_done')}</div><div className="num mt-1 text-2xl font-bold">{stats.done}<span className="text-[12px] font-bold text-ink3"> {t('common.cars')}</span></div></div>
        <div className="card-inset p-3.5"><div className="t-micro text-ink3">{t('me.issues')}</div><div className="num mt-1 text-2xl font-bold text-bad">{stats.issues}</div></div>
      </div>

      {/* appearance */}
      <div className="card mb-5 p-4 sm:p-5">
        <div className="t-micro text-ink3">{t('me.appearance')}</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" data-testid="me-theme-dark" onClick={() => theme !== 'dark' && toggle()} className={`tap flex min-h-[54px] items-center justify-center gap-2 whitespace-nowrap rounded-btn border px-2 text-[13.5px] font-bold ${theme === 'dark' ? 'border-accent bg-accentSoft text-accent' : 'border-hairline bg-card text-ink2'}`}>
            <Moon size={16} className="shrink-0" /> {t('me.night')}
          </button>
          <button type="button" data-testid="me-theme-light" onClick={() => theme !== 'light' && toggle()} className={`tap flex min-h-[54px] items-center justify-center gap-2 whitespace-nowrap rounded-btn border px-2 text-[13.5px] font-bold ${theme === 'light' ? 'border-route bg-routeSoft text-route' : 'border-hairline bg-card text-ink2'}`}>
            <Sun size={16} className="shrink-0" /> {t('me.day')}
          </button>
        </div>
      </div>

      <div className="card mb-5 p-4 sm:p-5">
        <div className="t-micro text-ink3">{t('me.language')}</div>
        <p className="t-caption mb-3 mt-0.5 text-ink2">{t('me.language_sub')}</p>
        <LangSwitch />
      </div>

      <LinkedAccounts />

      {/* telegram link */}
      <div className="card mb-5 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[14px] font-bold"><Send size={14} className="text-route" /> {t('tg.title')}</div>
            <p className="t-caption mt-1 text-ink2">{t('tg.sub')}</p>
          </div>
          {session.telegram_linked || tgLink?.linked ? <span className="chip chip-good shrink-0"><Check size={12} /> {t('tg.connected')}</span> : null}
        </div>
        {session.telegram_linked || tgLink?.linked ? null : tgLink ? (
          <div className="mt-3 space-y-2">
            <a href={tgLink.deepLink} target="_blank" rel="noreferrer" className="btn-primary" data-testid="tg-link-open"><Send size={14} /> {t('tg.connect')} · @{tgLink.botUsername}</a>
            <button className="btn-quiet w-full text-[13px]" onClick={async () => { await copyText(tgLink.deepLink); showToast(t('common.copied')); }}><MessageCircle size={14} /> {t('tg.copy_link')}</button>
          </div>
        ) : (
          <button className="btn-quiet mt-3 w-full" data-testid="tg-link-start" onClick={startTelegramLink} disabled={tgBusy}>
            <Send size={14} /> {tgBusy ? t('common.loading') : t('tg.connect')}
          </button>
        )}
      </div>

      <div className="card mb-5 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="t-micro text-ink3">{t('me.sync')}</div>
            <div className="mt-0.5 text-[14px] font-bold">{online ? t('sync.online') : t('sync.offline')} · {queueCount > 0 ? t('sync.pending_ops', { n: queueCount }) : t('me.synced')}</div>
          </div>
          <button className="btn-quiet !min-h-[44px] shrink-0 text-[12.5px]" data-testid="me-sync-now" onClick={async () => { await syncNow(); showToast(t('sync.synced')); }} disabled={syncing || !online}>
            <RefreshCw size={12} className={syncing ? 'animate-spin' : ''} /> {syncing ? t('sync.syncing') : t('me.sync_now')}
          </button>
        </div>
        <div className="t-caption mt-2 space-y-0.5 text-ink3">
          <div>{t('me.queued_photos', { n: pendingPhotos.length })}</div>
          <div>{lastSync ? t('me.last_synced', { t: fmtClock(lastSync) }) : t('me.never_synced')}</div>
        </div>
      </div>

      {/* Role preview is Demo-only: real Worker / Manager accounts never see a role switch. */}
      {session.demo ? (
        <div className="card mb-5 p-4 sm:p-5" data-testid="me-role-switch-card">
          <div className="t-micro text-ink3">{t('me.role_switch')}</div>
          <p className="t-caption mb-3 mt-0.5 text-ink2">{t('me.current_role')}: {roleLabel}</p>
          <button
            className="btn-quiet w-full"
            data-testid="me-role-switch"
            onClick={() => { const next = viewRole === 'worker' ? 'manager' : 'worker'; setViewRole(next); showToast(next === 'manager' ? t('header.role_manager') : t('header.role_worker')); }}
          >
            {viewRole === 'worker' ? t('me.switch_manager') : t('me.switch_worker')}
          </button>
        </div>
      ) : null}

      {/* ── Korean holiday night-offs + 1-tap calendar sync (.ics / Apple / Google) ── */}
      <HolidayCalendar prefix="me" />

      <DeleteAccountCard />

      <div className="card-inset mb-3 p-4">
        <div className="inline-flex items-center gap-1.5 text-[14px] font-bold"><Smartphone size={14} className="text-ink2" /> {t('me.install_title')}</div>
        <p className="t-caption mt-1 break-keep text-ink2">{t('me.install_sub')}</p>
      </div>

      <div className="mb-4 flex items-center justify-between px-1 text-[11.5px] text-ink3">
        <span>NightOps v3.0.13</span>
        <button className="tap-text font-semibold underline underline-offset-2" data-testid="me-leave" onClick={() => setLeaveOpen(true)}>{t('me.leave')}</button>
      </div>

      <Sheet open={leaveOpen} onClose={() => setLeaveOpen(false)} title={t('me.leave')}>
        <p className="t-secondary mb-4 text-ink2">{t('me.leave_confirm')}</p>
        <div className="flex gap-2">
          <button className="btn-quiet flex-1" onClick={() => setLeaveOpen(false)}>{t('common.cancel')}</button>
          <button
            className="btn-danger flex-1"
            data-testid="me-leave-confirm"
            onClick={async () => { setLeaveOpen(false); await leaveAll(); }}
          >
            <LogOut size={14} /> {t('common.confirm')}
          </button>
        </div>
      </Sheet>
    </div>
  );
}
