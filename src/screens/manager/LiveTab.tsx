import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// Motion respects prefers-reduced-motion (global rule in styles.css).
import { CalendarDays, Copy, MessageSquare, Radio, Reply, Send, Users } from 'lucide-react';
import { useApp } from '../../lib/store';
import { liveApi } from '../../lib/api';
import { Empty, Sheet, TagPill } from '../../components/ui';
import { WorkerBadge, WorkerPickChip } from '../../components/WorkerBadge';
import { holidayName, upcomingHolidays } from '../../shared/holidays';
import type { ChatMessage, Job, LivePayload, WorkerStat } from '../../shared/types';
import { cls, copyText, fmtClock, minutes } from '../../lib/utils';

const QUICK = ['msg.quick_ask', 'msg.quick_good', 'msg.quick_careful', 'msg.quick_finish'] as const;
const KO_CHIPS = ['기스주의', 'Wax 세차', '전체유리', '하단 신경', '휠 집중', '스티커', '실내 포함']; 

export function LiveTab() {
  const app = useApp();
  const { t, lang, session, shift, jobs: localJobs, vehicles, online, managerReply, closeShift, showToast, sendMessage, mergeDispatch, messages: localMessages } = app;
  const [live, setLive] = useState<LivePayload | null>(null);
  const [replyFor, setReplyFor] = useState<Job | null>(null);
  const [replyText, setReplyText] = useState('');
  const [now, setNow] = useState(Date.now());
  const [closing, setClosing] = useState(false);
  // direct messaging composer
  const [composer, setComposer] = useState<{ open: boolean; worker: WorkerStat | null; mode: 'chat' | 'new_car' }>({ open: false, worker: null, mode: 'chat' });
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);
  const aliveRef = useRef(true);

  const fetchLive = useCallback(async () => {
    if (!session || !online || session.token === 'local') return;
    try {
      const data = await liveApi(session.token, shift?.id || '');
      if (!aliveRef.current) return; // logged out / unmounted mid-poll: drop the stale payload
      setLive(data);
    } catch { /* offline: fall back to local */ }
  }, [session, online, shift?.id]);

  useEffect(() => {
    aliveRef.current = true;
    void fetchLive();
    const id = window.setInterval(() => { setNow(Date.now()); if (aliveRef.current) void fetchLive(); }, 8000);
    return () => { aliveRef.current = false; window.clearInterval(id); };
  }, [fetchLive]);

  const jobs: Job[] = live?.jobs?.length ? live.jobs : localJobs;
  const messages: ChatMessage[] = live?.messages?.length ? live.messages : localMessages;
  const activeShift = live?.shift ?? shift;
  const alerts = useMemo(() => jobs.filter((j) => j.status === 'cant_find' || j.status === 'issue'), [jobs]);
  const done = jobs.filter((j) => j.status === 'done');
  const inProg = jobs.filter((j) => j.status === 'in_progress');
  const remaining = jobs.filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find');
  const durs = done.map((j) => j.duration_sec || 0).filter((d) => d > 0);
  const avgSec = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
  const eta = avgSec && remaining.length ? now + remaining.length * avgSec : null;

  const workers: WorkerStat[] = useMemo(() => {
    if (live?.workers?.length) return live.workers.filter((w) => w.role === 'worker' || live.workers.length === 1);
    if (!session) return [];
    return [{
      session_id: session.id, name: session.name, role: session.role, lang: session.lang,
      done: done.length, skipped: jobs.filter((j) => j.status === 'skipped').length,
      issues: jobs.filter((j) => j.status === 'issue').length, cant_find: jobs.filter((j) => j.status === 'cant_find').length,
      in_progress: inProg.length, avg_sec: avgSec, online, last_seen_at: now,
      current_job: inProg[0] || null,
    }];
  }, [live, jobs, session, avgSec, online, now, done.length, inProg]);

  useEffect(() => { threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' }); }, [messages.length, composer.open]);

  const openComposer = (worker: WorkerStat | null, mode: 'chat' | 'new_car' = 'chat') => {
    setComposer({ open: true, worker, mode });
    setDraft('');
  };

  const submitComposer = async () => {
    if (!draft.trim() || sending) return;
    setSending(true);
    try {
      if (composer.mode === 'new_car' && activeShift) {
        const res = await mergeDispatch(activeShift.id, draft.trim(), composer.worker?.session_id ?? null);
        if (res.added_count > 0) showToast(t('msg.drop_added'));
        else showToast(t('merge.none'));
      } else {
        await sendMessage(draft.trim(), { to_session_id: composer.worker?.session_id ?? null, kind: 'chat' });
        showToast(t('msg.sent'));
      }
      setComposer((c) => ({ ...c, open: false }));
      setDraft('');
      void fetchLive();
    } catch (e: any) {
      showToast(e?.message || t('auth.error'));
    } finally { setSending(false); }
  };

  const suggestReply = (j: Job) => {
    const key = j.plate_key || (j.plate || '').replace(/[^0-9]/g, '');
    const mem = vehicles.find((v) => v.plate_key === key);
    return mem ? [mem.model, mem.color].filter(Boolean).join(' ').trim() : '';
  };

  const sendReply = async () => {
    if (!replyFor || !replyText.trim()) return;
    const j = replyFor;
    const text = replyText.trim();
    setReplyFor(null); setReplyText('');
    await managerReply(j.id, text);
    showToast(t('live.reply_sent'));
    void fetchLive();
  };

  const summaryKo = () => {
    const lines = [
      `오늘 세차 완료 ${done.length}/${jobs.length}`,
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
      <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-3">
        <Empty icon={<Radio size={24} />} title={t('live.title')} sub={t('live.no_shift')} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-8 pt-3">
      {(() => {
        const todayK = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
        const next = upcomingHolidays(todayK, 1)[0];
        if (!next) return null;
        return (
          <div className="card mb-3 flex items-center gap-2.5 border-warn/30 bg-warn/5 p-3" data-testid="live-holiday-banner">
            <CalendarDays size={18} className="shrink-0 text-warn" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-bold">{next.date} {holidayName(next, lang)} → {next.night_off_date} {t('team.night_off')}</div>
              <div className="t-caption text-ink2">{t('team.holidays_sub')}</div>
            </div>
          </div>
        );
      })()}

      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.03em]">{t('live.title')}</h1>
          <p className="t-caption text-ink2">{t('live.sub')} · {t('live.live_polling')}</p>
        </div>
        <div className="text-right">
          <div className="t-caption text-ink3">{activeShift.date} · {activeShift.status}</div>
          {activeShift.status !== 'closed' ? (
            <button className="btn-quiet mt-1 whitespace-nowrap !min-h-[44px] !px-3 text-[12px]" data-testid="live-close-shift" onClick={doClose} disabled={closing}>{t('live.close_shift')}</button>
          ) : <span className="chip chip-grey mt-1">{activeShift.status}</span>}
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-2 lg:grid-cols-4">
        <div className="card-inset p-3.5"><div className="t-micro text-ink3">{t('live.done')}</div><div className="num mt-1 text-2xl font-bold text-accent" data-testid="live-done">{done.length}<span className="text-[14px] font-bold text-ink3"> / {jobs.length}</span></div></div>
        <div className="card-inset p-3.5"><div className="t-micro text-ink3">{t('live.in_progress')}</div><div className="num mt-1 text-2xl font-bold text-route">{inProg.length}</div></div>
        <div className="card-inset p-3.5"><div className="t-micro text-ink3">{t('live.remaining')}</div><div className="num mt-1 text-2xl font-bold">{remaining.length}</div></div>
        <div className="card-inset p-3.5"><div className="t-micro text-ink3">{t('live.eta')}</div><div className="num mt-1 text-2xl font-bold text-warn">{eta ? fmtClock(eta) : '--:--'}</div></div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div>
          <h2 className="t-micro mb-2 text-ink3">{t('live.workers')} · {workers.length}</h2>
          {workers.length === 0 ? <Empty icon={<Users size={20} />} title={t('live.no_workers')} /> : (
            <div className="space-y-2">
              {workers.map((w) => (
                <div key={w.session_id} className="card p-4 sm:p-5" data-testid="live-worker-card">
                  <div className="flex items-center gap-2">
                    <span className={cls('h-2.5 w-2.5 rounded-full', w.online ? 'bg-accent' : 'bg-ink3')} />
                    <WorkerBadge name={w.name} seed={w.session_id} size="xs" />
                    <span className="truncate text-[15px] font-bold">{w.name}</span>
                    <span className="chip chip-grey">{w.role === 'manager' ? t('team.manager') : t('team.worker')}</span>
                    {w.telegram_linked ? <span className="chip bg-routeSoft text-route text-[10px]">TG</span> : null}
                    <span className="num t-caption ml-auto text-ink3">{w.avg_sec ? t('live.pace', { n: minutes(w.avg_sec) }) : '—'}</span>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2">
                    <div className="bar flex-1"><i style={{ width: `${Math.min(100, Math.round(((w.done + w.skipped + w.issues) / Math.max(1, jobs.length)) * 100))}%` }} /></div>
                    <span className="num text-[12px] font-bold">{t('live.worker_done_today', { n: w.done })}</span>
                  </div>
                  <div className="t-caption mt-2 flex flex-wrap gap-x-3 gap-y-1 text-ink2">
                    <span>{t('team.issues')} {w.issues}</span>
                    <span>{t('today.not_found')} {w.cant_find}</span>
                    <span>{t('today.skip')} {w.skipped}</span>
                    {w.current_job ? <span className="font-semibold text-route">{t('live.current')}: {w.current_job.floor_code} · {w.current_job.pillar_code} {w.current_job.plate || ''}</span> : null}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button type="button" className="btn-quiet !min-h-[44px] flex-1 text-[12.5px]" data-testid={`live-msg-${w.session_id}`} onClick={() => openComposer(w, 'chat')}>
                      <MessageSquare size={14} /> {t('msg.quick_message')}
                    </button>
                    <button type="button" className="btn-quiet whitespace-nowrap !min-h-[44px] flex-1 !px-2 text-[12.5px]" data-testid={`live-car-${w.session_id}`} onClick={() => openComposer(w, 'new_car')}>
                      <Send size={14} /> {t('msg.quick_new_car')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* live message thread */}
          <h2 className="t-micro mb-2 mt-5 text-ink3">{t('msg.title')} · {messages.length}</h2>
          <div className="card flex max-h-[320px] flex-col overflow-hidden" data-testid="live-messages">
            <div ref={threadRef} className="flex-1 space-y-2 overflow-y-auto p-3 scrollbar-none">
              {messages.length === 0 ? <p className="t-caption p-2 text-center text-ink3">{t('msg.empty')}</p> : messages.map((m) => {
                const ko = m.original_lang === 'ko' ? m.original_text : (m.translations?.ko || '');
                const uz = m.original_lang === 'uz' ? m.original_text : (m.translations?.uz || '');
                const mine = m.from_role === 'manager';
                return (
                  <div key={m.id} className={cls('max-w-[88%] rounded-[15px] px-3 py-2', mine ? 'ml-auto rounded-br-sm bg-accentSoft text-ink' : 'rounded-bl-sm bg-inset text-ink')} data-testid="live-msg-row">
                    <div className="t-caption flex items-center gap-1.5 text-ink3">
                      <span className="font-bold">{mine ? t('msg.from_manager') : t('msg.from_worker')}</span>
                      {m.kind === 'new_car' ? <span className="chip bg-routeSoft text-route text-[9.5px] px-1.5 py-0.5">{t('msg.new_car')}</span> : null}
                      <span className="num">{fmtClock(m.created_at)}</span>
                    </div>
                    {ko ? <div className="mt-0.5 text-[14px] font-bold" lang="ko">{ko}</div> : null}
                    {uz && uz !== ko ? <div className="text-[12.5px] font-medium text-ink2">{uz}</div> : null}
                  </div>
                );
              })}
            </div>
            <div className="flex gap-2 border-t border-hairline p-2.5">
              <button type="button" className="btn-primary !min-h-[44px] !w-auto !px-4 !text-[13px]" data-testid="live-compose-open" onClick={() => openComposer(null, 'chat')}>
                <MessageSquare size={14} /> {t('msg.quick_message')}
              </button>
              <button type="button" className="btn-quiet whitespace-nowrap !min-h-[44px] flex-1 text-[13px]" data-testid="live-drop-open" onClick={() => openComposer(workers[0] || null, 'new_car')}>
                <Send size={14} /> {t('msg.quick_new_car')}
              </button>
            </div>
          </div>
        </div>

        <div>
          <h2 className="t-micro mb-2 text-ink3">{t('live.alerts')} {alerts.length ? `· ${alerts.length}` : ''}</h2>
          {alerts.length === 0 ? (
            <div className="card p-4 sm:p-5 text-[13px] text-ink2">{t('live.no_alerts')}</div>
          ) : (
            <div className="space-y-2">
              {alerts.map((j) => (
                <div key={j.id} className={cls('card border-l-4 p-4', j.status === 'issue' ? 'border-l-bad' : 'border-l-warn')} data-testid="live-alert">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cls('chip', j.status === 'issue' ? 'chip-bad' : 'chip-warn')}>{j.status === 'issue' ? t('live.issue_alert') : t('live.not_found_alert')}</span>
                    <span className="num font-bold text-route">{j.floor_code} · {j.pillar_code}</span>
                    <span className="num text-[18px] font-bold">{j.plate || '—'}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">{j.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}</div>
                  {j.manager_reply ? (
                    <div className="mt-2 flex items-start gap-1.5 rounded-[12px] border border-route/30 bg-routeSoft px-3 py-2 text-[12px] text-route"><Reply size={12} className="mt-0.5 shrink-0" /> <span>{t('today.manager_reply')}: <b lang="ko">{j.manager_reply}</b></span></div>
                  ) : (
                    <button className="btn-primary mt-3 !min-h-[44px] !text-[13px]" data-testid="live-reply-open" onClick={() => { setReplyFor(j); setReplyText(suggestReply(j)); }}>
                      <MessageSquare size={14} /> {t('live.reply')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <h2 className="t-micro mb-2 mt-5 text-ink3">{t('live.summary_title')}</h2>
          <div className="card p-4">
            <pre className="whitespace-pre-wrap rounded-[14px] bg-inset p-3 font-sans text-[12px] leading-relaxed text-ink2">{summaryKo()}</pre>
            <button className="btn-quiet mt-3 w-full !min-h-[44px] text-[13px]" data-testid="live-copy-summary" onClick={async () => { await copyText(summaryKo()); showToast(t('live.summary_copied')); }}>
              <Copy size={14} /> {t('live.copy_summary')}
            </button>
          </div>
        </div>
      </div>

      {/* direct message / new-car drop composer */}
      <Sheet
        open={composer.open}
        onClose={() => setComposer((c) => ({ ...c, open: false }))}
        title={composer.mode === 'new_car' ? t('msg.quick_new_car') : t('msg.quick_message')}
      >
        <div data-testid="msg-composer">
          <div className="mb-3 flex gap-2">
            {(['chat', 'new_car'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setComposer((c) => ({ ...c, mode: m }))} className={cls('tap min-h-[44px] flex-1 rounded-btn border text-[13px] font-bold', composer.mode === m ? 'border-accent bg-accentSoft text-accent' : 'border-hairline bg-card text-ink2')}>
                {m === 'chat' ? t('msg.quick_message') : t('msg.quick_new_car')}
              </button>
            ))}
          </div>
          {workers.length > 1 && (
            <div className="mb-3">
              <div className="t-micro mb-1.5 text-ink3">{t('disp.assign_to')}</div>
              <div className="flex flex-wrap gap-1.5">
                {workers.map((w) => (
                  <WorkerPickChip key={w.session_id} name={w.name} seed={w.session_id} selected={composer.worker?.session_id === w.session_id} onClick={() => setComposer((c) => ({ ...c, worker: w }))} testid={`composer-worker-${w.session_id}`} />
                ))}
              </div>
            </div>
          )}
          <div className="mb-2 flex flex-wrap gap-1.5" data-testid="live-ko-chips">
            {KO_CHIPS.map((label) => (
              <button
                key={label}
                type="button"
                data-testid={`live-ko-chip-${label}`}
                onClick={() => setDraft((prev) => (prev.includes(label) ? prev : prev ? `${prev} ${label}` : label))}
                className="min-h-[44px] rounded-full border border-hairline bg-inset px-3 py-1.5 text-[12px] font-bold text-ink2 tap"
              >{label}</button>
            ))}
          </div>
          {composer.mode === 'new_car' ? (
            <textarea
              className="field min-h-[120px] text-[16px] leading-relaxed"
              data-testid="msg-composer-input"
              placeholder={t('merge.placeholder_default')}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false}
              autoFocus
            />
          ) : (
            <>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {QUICK.map((k) => (
                  <button key={k} type="button" onClick={() => setDraft(t(k))} className="chip chip-grey tap">{t(k)}</button>
                ))}
              </div>
              <input
                className="field"
                aria-label={t('msg.placeholder')}
                data-testid="msg-composer-input"
                placeholder={t('msg.placeholder')}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitComposer(); }}
                autoFocus
              />
            </>
          )}
          <p className="t-caption mt-2 text-ink3">{t('msg.tg_pushed')} · {t('msg.auto_translated')}</p>
          <button className="btn-primary mt-3" data-testid="msg-composer-send" onClick={submitComposer} disabled={sending || !draft.trim()}>
            <Send size={14} /> {sending ? t('common.loading') : t('msg.send')}
          </button>
        </div>
      </Sheet>

      <Sheet open={!!replyFor} onClose={() => setReplyFor(null)} title={replyFor ? `${replyFor.floor_code} · ${replyFor.pillar_code} ${replyFor.plate || ''}` : ''}>
        {replyFor && (
          <div>
            <div className="mb-3 flex flex-wrap gap-1.5">{replyFor.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} size="md" />)}</div>
            <label className="t-micro mb-1.5 block text-ink3" htmlFor="live-reply-input">{t('live.reply')}</label>
            <input id="live-reply-input" className="field mb-3" aria-label={t('live.reply')} data-testid="live-reply-input" placeholder={t('live.reply_ph')} value={replyText} onChange={(e) => setReplyText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void sendReply(); }} autoFocus />
            <button className="btn-primary" data-testid="live-reply-send" onClick={sendReply} disabled={!replyText.trim()}>{t('live.send_reply')}</button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
