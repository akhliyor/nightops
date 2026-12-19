import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../lib/store';
import { liveApi } from '../../lib/api';
import { Empty, Sheet, TagPill } from '../../components/ui';
import type { Job, LivePayload, WorkerStat } from '../../shared/types';
import { cls, copyText, fmtClock, minutes } from '../../lib/utils';

export function LiveTab() {
  const app = useApp();
  const { t, lang, session, shift, jobs: localJobs, vehicles, online, managerReply, closeShift, showToast } = app;
  const [live, setLive] = useState<LivePayload | null>(null);
  const [replyFor, setReplyFor] = useState<Job | null>(null);
  const [replyText, setReplyText] = useState('');
  const [now, setNow] = useState(Date.now());
  const [closing, setClosing] = useState(false);

  const fetchLive = useCallback(async () => {
    if (!session || !online || session.token === 'local') return;
    try {
      const data = await liveApi(session.token, shift?.id || '');
      setLive(data);
    } catch { /* offline: fall back to local */ }
  }, [session, online, shift?.id]);

  useEffect(() => {
    void fetchLive();
    const id = window.setInterval(() => { setNow(Date.now()); void fetchLive(); }, 10000);
    return () => window.clearInterval(id);
  }, [fetchLive]);

  const jobs: Job[] = live?.jobs?.length ? live.jobs : localJobs;
  const activeShift = live?.shift ?? shift;
  const alerts = useMemo(() => jobs.filter((j) => j.status === 'cant_find' || j.status === 'issue'), [jobs]);
  const done = jobs.filter((j) => j.status === 'done');
  const inProg = jobs.filter((j) => j.status === 'in_progress');
  const remaining = jobs.filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find');
  const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
  const avgSec = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
  const eta = avgSec && remaining.length ? now + remaining.length * avgSec : null;

  const workers: WorkerStat[] = useMemo(() => {
    if (live?.workers?.length) return live.workers;
    // fallback: derive from local jobs (single manager view)
    if (!session) return [];
    const mine = jobs.filter((j) => j.assigned_worker_id === session.id || !j.assigned_worker_id);
    const d = mine.filter((j) => j.status === 'done');
    return [{
      session_id: session.id, name: session.name, role: session.role, lang: session.lang,
      done: d.length, skipped: mine.filter((j) => j.status === 'skipped').length,
      issues: mine.filter((j) => j.status === 'issue').length, cant_find: mine.filter((j) => j.status === 'cant_find').length,
      in_progress: mine.filter((j) => j.status === 'in_progress').length, avg_sec: avgSec,
      online: online, last_seen_at: now,
      current_job: mine.find((j) => j.status === 'in_progress') || null,
    }];
  }, [live, jobs, session, avgSec, online, now]);

  const shiftTitle = activeShift ? `${activeShift.date} · ${activeShift.status}` : '';

  const suggestReply = (j: Job) => {
    if (j.plate === '4483') return 'BMW 5 검은색';
    const key = j.plate_key || (j.plate || '').replace(/[^0-9]/g, '');
    const mem = vehicles.find((v) => v.plate_key === key);
    return mem ? [mem.model, mem.color].filter(Boolean).join(' ').trim() : '';
  };

  const sendReply = async () => {
    if (!replyFor || !replyText.trim()) return;
    const j = replyFor;
    const text = replyText.trim();
    setReplyFor(null);
    setReplyText('');
    await managerReply(j.id, text);
    showToast(t('live.reply_sent'));
    void fetchLive();
  };

  const summaryKo = () => {
    const lines = [
      `✅ 오늘 세차 완료 ${done.length}/${jobs.length}`,
      ...done.map((j) => `${j.floor_code} ${j.pillar_code} ${j.plate || ''}`.trim()),
      `미실시 ${jobs.filter((j) => j.status === 'skipped').length} · 문제 ${jobs.filter((j) => j.status === 'issue').length}`,
      `완료 시각 ${fmtClock(done.length ? Math.max(...done.map((j) => j.done_at || 0)) : Date.now())}`,
    ];
    return lines.join('\n');
  };

  const doClose = async () => {
    setClosing(true);
    await closeShift();
    setClosing(false);
    showToast(t('live.shift_closed_toast'));
    void fetchLive();
  };

  if (!activeShift || jobs.length === 0) {
    return (
      <div className="px-4 pt-2 pb-6 max-w-3xl mx-auto">
        <h1 className="text-xl font-extrabold tracking-tight mb-3">{t('live.title')}</h1>
        <Empty icon="📡" title={t('live.title')} sub={t('live.no_shift')} />
      </div>
    );
  }

  return (
    <div className="px-4 pt-2 pb-6 max-w-5xl mx-auto">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">{t('live.title')}</h1>
          <p className="text-[11px] text-muted">{t('live.sub')} · {t('live.live_polling')}</p>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-muted">{shiftTitle}</div>
          {activeShift.status !== 'closed' ? (
            <button className="btn-ghost !min-h-[40px] !px-3 text-xs mt-1" data-testid="live-close-shift" onClick={doClose} disabled={closing}>{t('live.close_shift')}</button>
          ) : (
            <span className="chip bg-white/5 text-muted border border-line mt-1">{activeShift.status}</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mb-4">
        <div className="card-flat p-3">
          <div className="label">{t('live.done')}</div>
          <div className="text-2xl font-black tabular mt-1 text-emerald" data-testid="live-done">{done.length}<span className="text-sm text-muted"> / {jobs.length}</span></div>
        </div>
        <div className="card-flat p-3">
          <div className="label">{t('live.in_progress')}</div>
          <div className="text-2xl font-black tabular mt-1 text-cyan">{inProg.length}</div>
        </div>
        <div className="card-flat p-3">
          <div className="label">{t('live.remaining')}</div>
          <div className="text-2xl font-black tabular mt-1">{remaining.length}</div>
        </div>
        <div className="card-flat p-3">
          <div className="label">{t('live.eta')}</div>
          <div className="text-2xl font-black tabular mt-1 text-amber">{eta ? fmtClock(eta) : '--:--'}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div>
          <h2 className="label mb-2">{t('live.workers')}</h2>
          {workers.length === 0 ? (
            <Empty icon="👥" title={t('live.no_workers')} />
          ) : (
            <div className="space-y-2">
              {workers.map((w) => (
                <div key={w.session_id} className="card p-4" data-testid="live-worker-card">
                  <div className="flex items-center gap-2">
                    <span className={cls('w-2.5 h-2.5 rounded-full', w.online ? 'bg-emerald' : 'bg-muted')} />
                    <span className="font-extrabold">{w.name}</span>
                    <span className="chip bg-white/5 text-muted border border-line">{w.role === 'manager' ? t('team.manager') : t('team.worker')}</span>
                    <span className="ml-auto text-xs text-muted tabular">{w.avg_sec ? t('live.pace', { n: minutes(w.avg_sec) }) : '—'}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-2.5">
                    <div className="flex-1 h-2 rounded-full bg-white/5 overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-cyan to-emerald" style={{ width: `${Math.min(100, Math.round(((w.done + w.skipped + w.issues) / Math.max(1, jobs.length)) * 100))}%` }} />
                    </div>
                    <span className="text-xs font-bold tabular">{t('live.worker_done_today', { n: w.done })}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted mt-2">
                    <span>{t('team.issues')} {w.issues}</span>
                    <span>{t('today.not_found')} {w.cant_find}</span>
                    <span>{t('today.skip')} {w.skipped}</span>
                    {w.current_job ? (
                      <span className="text-cyan font-semibold">{t('live.current')}: {w.current_job.floor_code} · {w.current_job.pillar_code} {w.current_job.plate || ''}</span>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div>
          <h2 className="label mb-2">{t('live.alerts')} {alerts.length ? `· ${alerts.length}` : ''}</h2>
          {alerts.length === 0 ? (
            <div className="card p-4 text-sm text-muted">{t('live.no_alerts')}</div>
          ) : (
            <div className="space-y-2">
              {alerts.map((j) => (
                <div key={j.id} className={cls('card p-4 border-l-4', j.status === 'issue' ? 'border-l-danger' : 'border-l-amber')} data-testid="live-alert">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={cls('chip border', j.status === 'issue' ? 'bg-danger/15 text-danger border-danger/40' : 'bg-amber/15 text-amber border-amber/40')}>
                      {j.status === 'issue' ? `🚩 ${t('live.issue_alert')}` : `⚠ ${t('live.not_found_alert')}`}
                    </span>
                    <span className="font-extrabold text-cyan">{j.floor_code} · {j.pillar_code}</span>
                    <span className="text-xl font-black tabular">{j.plate || '—'}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {j.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}
                  </div>
                  {j.manager_reply ? (
                    <div className="mt-2 text-xs text-cyan bg-cyan/10 border border-cyan/30 rounded-xl px-3 py-2">↩ {t('today.manager_reply')}: <b>{j.manager_reply}</b></div>
                  ) : (
                    <button
                      className="btn-cyan w-full mt-3 !min-h-[44px] text-sm"
                      data-testid="live-reply-open"
                      onClick={() => { setReplyFor(j); setReplyText(suggestReply(j)); }}
                    >↩ {t('live.reply')}</button>
                  )}
                </div>
              ))}
            </div>
          )}

          <h2 className="label mb-2 mt-5">{t('live.summary_title')}</h2>
          <div className="card p-4">
            <pre className="text-xs text-ink/85 whitespace-pre-wrap font-sans leading-relaxed">{summaryKo()}</pre>
            <button className="btn-ghost w-full mt-3 !min-h-[44px] text-sm" data-testid="live-copy-summary" onClick={async () => { await copyText(summaryKo()); showToast(t('live.summary_copied')); }}>
              📋 {t('live.copy_summary')}
            </button>
          </div>
        </div>
      </div>

      <Sheet open={!!replyFor} onClose={() => setReplyFor(null)} title={replyFor ? `${replyFor.floor_code} · ${replyFor.pillar_code} ${replyFor.plate || ''}` : ''}>
        {replyFor && (
          <div>
            <div className="flex flex-wrap gap-1.5 mb-3">{replyFor.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} size="md" />)}</div>
            <label className="label block mb-1.5">{t('live.reply')}</label>
            <input
              className="input mb-3"
              data-testid="live-reply-input"
              placeholder={t('live.reply_ph')}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void sendReply(); }}
              autoFocus
            />
            <button className="btn-primary w-full" data-testid="live-reply-send" onClick={sendReply} disabled={!replyText.trim()}>{t('live.send_reply')}</button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
