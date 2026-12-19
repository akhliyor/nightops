import React, { useMemo, useState } from 'react';
import { useApp } from '../../lib/store';
import { LangSwitch, Sheet } from '../../components/ui';
import { fmtClock, minutes } from '../../lib/utils';

export function MeTab() {
  const app = useApp();
  const { t, lang, session, company, building, shift, jobs, online, queueCount, syncing, lastSync, viewRole, setViewRole, syncNow, showToast, leaveAll, pendingPhotos } = app;
  const [leaveOpen, setLeaveOpen] = useState(false);

  const stats = useMemo(() => {
    const done = jobs.filter((j) => j.status === 'done');
    const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
    const avg = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
    const totalSec = durs.reduce((a, b) => a + b, 0);
    return { done: done.length, total: jobs.length, avg, totalSec, issues: jobs.filter((j) => j.status === 'issue').length, skipped: jobs.filter((j) => j.status === 'skipped').length };
  }, [jobs]);

  if (!session) return null;

  return (
    <div className="px-4 pt-2 pb-6 max-w-2xl mx-auto">
      <h1 className="text-xl font-extrabold tracking-tight mb-3">{t('me.title')}</h1>

      <div className="card p-4 mb-3">
        <div className="flex items-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan to-emerald text-obsidian flex items-center justify-center text-2xl font-black shrink-0">
            {(session.name || 'N').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-lg font-extrabold truncate">{session.name}</div>
            <div className="text-xs text-muted truncate">{company?.name_ko || company?.name || '—'} · {building?.name_ko || building?.name || '—'}</div>
            <div className="flex gap-1.5 mt-1.5 flex-wrap">
              <span className="chip bg-cyan/15 text-cyan border border-cyan/40">{viewRole === 'manager' ? t('team.manager') : t('team.worker')}</span>
              {session.demo ? <span className="chip bg-violet/15 text-violet border border-violet/40">{t('me.demo_session')}</span> : null}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        <div className="card-flat p-3">
          <div className="label">{t('me.cars_tonight')}</div>
          <div className="text-2xl font-black tabular mt-1" data-testid="me-done">{stats.done}<span className="text-sm text-muted font-bold"> / {stats.total}</span></div>
        </div>
        <div className="card-flat p-3">
          <div className="label">{t('me.min_per_car')}</div>
          <div className="text-2xl font-black tabular mt-1">{stats.avg ? minutes(stats.avg) : '—'}<span className="text-xs text-muted font-bold"> {t('common.min')}</span></div>
        </div>
        <div className="card-flat p-3">
          <div className="label">{t('me.total_done')}</div>
          <div className="text-2xl font-black tabular mt-1">{stats.totalSec ? Math.round(stats.totalSec / 60) : 0}<span className="text-xs text-muted font-bold"> {t('common.min')}</span></div>
        </div>
        <div className="card-flat p-3">
          <div className="label">{t('live.issues')}</div>
          <div className="text-2xl font-black tabular mt-1 text-danger">{stats.issues}</div>
        </div>
      </div>

      <div className="card p-4 mb-3">
        <div className="label mb-1">{t('me.language')}</div>
        <p className="text-[11px] text-muted mb-3">{t('me.language_sub')}</p>
        <LangSwitch />
      </div>

      <div className="card p-4 mb-3">
        <div className="flex items-center justify-between mb-2">
          <div>
            <div className="label">{t('me.sync')}</div>
            <div className="text-sm font-bold mt-0.5">{online ? t('sync.online') : t('sync.offline')} · {queueCount > 0 ? t('sync.pending_ops', { n: queueCount }) : t('me.synced')}</div>
          </div>
          <button className="btn-primary !min-h-[44px] !px-4 text-sm" data-testid="me-sync-now" onClick={async () => { await syncNow(); showToast(t('sync.synced')); }} disabled={syncing || !online}>
            {syncing ? t('sync.syncing') : `↻ ${t('me.sync_now')}`}
          </button>
        </div>
        <div className="text-[11px] text-muted space-y-0.5">
          <div>{t('me.queued_photos', { n: pendingPhotos.length })}</div>
          <div>{t('me.last_synced', { t: lastSync ? fmtClock(lastSync) : t('me.never_synced') })}</div>
        </div>
      </div>

      <div className="card p-4 mb-3">
        <div className="label mb-1">{t('me.role_switch')}</div>
        <p className="text-[11px] text-muted mb-3">{t('common.you')}: {session.name} · {session.role}</p>
        <button
          className="btn-ghost w-full"
          data-testid="me-role-switch"
          onClick={() => { const next = viewRole === 'worker' ? 'manager' : 'worker'; setViewRole(next); showToast(next === 'manager' ? t('header.role_manager') : t('header.role_worker')); }}
        >
          {viewRole === 'worker' ? `📋 ${t('me.switch_manager')}` : `🎯 ${t('me.switch_worker')}`}
        </button>
      </div>

      <div className="card-flat p-4 mb-3">
        <div className="font-bold text-sm">📱 {t('me.install_title')}</div>
        <p className="text-xs text-muted mt-1 leading-relaxed">{t('me.install_sub')}</p>
      </div>

      <div className="flex items-center justify-between text-[11px] text-muted px-1 mb-4">
        <span>NightOps v1.0.0</span>
        <button className="underline underline-offset-2" data-testid="me-leave" onClick={() => setLeaveOpen(true)}>{t('me.leave')}</button>
      </div>

      <Sheet open={leaveOpen} onClose={() => setLeaveOpen(false)} title={t('me.leave')}>
        <p className="text-sm text-muted mb-4">{t('me.leave_confirm')}</p>
        <div className="flex gap-2">
          <button className="btn-ghost flex-1" onClick={() => setLeaveOpen(false)}>{t('common.cancel')}</button>
          <button className="btn-danger flex-1" data-testid="me-leave-confirm" onClick={async () => { setLeaveOpen(false); await leaveAll(); }}>{t('common.confirm')}</button>
        </div>
      </Sheet>
    </div>
  );
}
