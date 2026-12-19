import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../lib/store';
import { useNow, useTranslated } from '../../lib/hooks';
import { nextHint } from '../../shared/route';
import type { Job, Vehicle } from '../../shared/types';
import { TagPill, Sheet, Empty } from '../../components/ui';
import { CarEditor } from '../../components/CarEditor';
import { ParsePanel } from '../../components/ParsePanel';
import { cls, fmtClock, fmtDateLocale, minutes, statusColor } from '../../lib/utils';

export function TodayTab({ onOpenRoute }: { onOpenRoute?: () => void }) {
  const app = useApp();
  const { t, lang, building, shift, jobs, vehicles, photos, pendingPhotos, jobEvent, undoDone, addPhoto, showToast, workerPos } = app;
  const now = useNow(15000);
  const [skipFor, setSkipFor] = useState<Job | null>(null);
  const [issueFor, setIssueFor] = useState<Job | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [carEdit, setCarEdit] = useState<{ open: boolean; vehicle: Partial<Vehicle> | null; plate: string }>({ open: false, vehicle: null, plate: '' });
  const [undo, setUndo] = useState<{ jobId: string } | null>(null);
  const undoTimer = useRef<number | null>(null);
  const startedRef = useRef<Set<string>>(new Set());
  const beforeInput = useRef<HTMLInputElement>(null);
  const afterInput = useRef<HTMLInputElement>(null);

  const ordered = useMemo(() => [...jobs].sort((a, b) => a.route_order - b.route_order), [jobs]);
  const current = useMemo(() => ordered.find((j) => j.status === 'in_progress') || ordered.find((j) => j.status === 'queued') || null, [ordered]);
  const doneJobs = jobs.filter((j) => j.status === 'done');
  const doneCount = doneJobs.length;
  const total = jobs.length;
  const remaining = jobs.filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find').length;
  const processed = jobs.filter((j) => j.status !== 'queued').length;
  const avgSec = useMemo(() => {
    const durs = doneJobs.map((j) => j.duration_sec || 0).filter((d) => d > 0);
    if (durs.length) return Math.round(durs.reduce((a, b) => a + b, 0) / durs.length);
    if (shift && processed > 0) return Math.max(60, Math.round((now - shift.starts_at) / processed));
    return null;
  }, [doneJobs, shift, processed, now]);
  const eta = avgSec && remaining > 0 ? now + remaining * avgSec : null;

  const memory = current ? findMemory(current, vehicles) : null;
  const noteTr = useTranslated(current?.note_original);
  const replyTr = useTranslated(current?.manager_reply);
  const next = current ? ordered.find((j) => j.id !== current.id && j.status === 'queued') : null;
  const cantFind = ordered.filter((j) => j.status === 'cant_find');

  // mark arrival (started_at) once per job so pace/duration is real
  useEffect(() => {
    if (!current) return;
    if (current.started_at) return;
    if (startedRef.current.has(current.id)) return;
    startedRef.current.add(current.id);
    void jobEvent(current.id, { started_at: Date.now() });
  }, [current?.id, current?.started_at, jobEvent]);

  const showUndoBar = (jobId: string) => {
    setUndo({ jobId });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 5000);
  };

  const markDone = async () => {
    if (!current) return;
    const j = current;
    const hint = next ? nextHint(j, next) : null;
    await jobEvent(j.id, { status: 'done', done_at: Date.now() });
    showToast(t('today.done_toast'));
    showUndoBar(j.id);
    void hint;
  };

  const markNotFound = async () => {
    if (!current) return;
    const j = current;
    await jobEvent(j.id, { status: 'cant_find', issue_note: 'not_found' }, {
      message: {
        kind: 'cant_find',
        original_text: `[${j.floor_code} ${j.pillar_code} ${j.plate || ''}] 못 찾았어요. 위치 알려주세요.`.trim(),
        original_lang: 'ko',
      },
    });
    showToast(t('today.not_found_done'));
    showUndoBar(j.id);
  };

  const doSkip = async (reasonKey: string, reasonText: string) => {
    if (!skipFor) return;
    const j = skipFor;
    setSkipFor(null);
    await jobEvent(j.id, { status: 'skipped', skip_reason: reasonText });
    showToast(t('today.skip_done'));
    showUndoBar(j.id);
  };

  const doIssue = async (kind: 'scratch' | 'cantwork' | 'photo') => {
    if (!issueFor) return;
    const j = issueFor;
    setIssueFor(null);
    const text = kind === 'scratch' ? '기스 발견' : kind === 'cantwork' ? '작업 불가' : '사진 필요';
    await jobEvent(j.id, { status: 'issue', issue_note: kind }, {
      message: { kind: 'issue', original_text: `[${j.floor_code} ${j.pillar_code} ${j.plate || ''}] ${text}`, original_lang: 'ko' },
    });
    showToast(t('today.issue_done'));
    showUndoBar(j.id);
  };

  const onPhotoPicked = async (kind: 'before' | 'after', file: File | null) => {
    if (!file || !current) return;
    await addPhoto(current.id, kind, file);
    showToast(t('today.photo_queued'));
  };

  const openMemoryEditor = () => {
    if (!current) return;
    if (memory) setCarEdit({ open: true, vehicle: memory, plate: memory.plate_display });
    else setCarEdit({ open: true, vehicle: null, plate: current.plate || current.pillar_code });
  };

  if (!shift || jobs.length === 0) {
    return (
      <div className="px-4 pt-3 pb-6">
        <Empty
          icon="📋"
          title={t('today.no_shift_title')}
          sub={t('today.no_shift_sub')}
          action={<button className="btn-primary w-full" data-testid="today-paste" onClick={() => setPasteOpen(true)}>📋 {t('today.paste_dispatch')}</button>}
        />
        <Sheet open={pasteOpen} onClose={() => setPasteOpen(false)} title={t('today.paste_dispatch')}>
          <ParsePanel onSaved={() => setPasteOpen(false)} />
        </Sheet>
      </div>
    );
  }

  return (
    <div className="px-4 pt-2 pb-6 max-w-2xl mx-auto">
      {/* shift strip */}
      <div className="card p-3.5 mb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('today.shift')}</div>
            <div className="text-sm font-bold truncate">{shift ? fmtDateLocale(shift.starts_at, lang) : ''} · {building?.wash_window || '21:00–03:00'}</div>
          </div>
          <div className="text-right">
            <div className="text-2xl font-black tabular text-ink" data-testid="today-progress">{t('today.progress', { done: doneCount, total })}</div>
            <div className="text-[11px] text-muted tabular">{t('today.remaining', { n: remaining })}</div>
          </div>
        </div>
        <div className="h-2 rounded-full bg-white/5 mt-3 overflow-hidden">
          <div className="h-full rounded-full bg-gradient-to-r from-cyan to-emerald transition-all" style={{ width: `${total ? Math.round((doneCount / total) * 100) : 0}%` }} />
        </div>
        <div className="flex flex-wrap gap-2 mt-3">
          <span className="chip bg-cyan/10 text-cyan border border-cyan/30">{t('today.pace', { n: avgSec ? minutes(avgSec) : '—' })}</span>
          <span className="chip bg-white/5 text-muted border border-line">{t('today.par', { n: 13.8 })}</span>
          {eta ? <span className="chip bg-emerald/10 text-emerald border border-emerald/30">⏱ {t('today.eta', { t: fmtClock(eta) })}</span> : null}
        </div>
      </div>

      {current ? (
        <div className="card p-5 relative overflow-hidden animate-riseIn" data-testid="today-hud">
          <div className="absolute -top-24 -right-20 w-64 h-64 rounded-full bg-emerald/10 blur-3xl pointer-events-none" />
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald">{t('today.next')}</span>
            <span className="text-xs font-bold text-muted tabular">{t('today.job_of', { n: current.route_order })} / {total}</span>
          </div>
          <div className="flex items-end gap-3 flex-wrap">
            <span className="text-5xl sm:text-6xl font-black tracking-tight text-cyan tabular" data-testid="today-pillar">{current.floor_code} · {current.pillar_code}</span>
            {current.needs_review ? <span className="chip bg-amber/15 text-amber border border-amber/40 mb-1.5">{t('today.review_needed')}</span> : null}
          </div>
          <div className="text-7xl sm:text-8xl font-black tracking-tight leading-none mt-2 tabular" data-testid="today-plate">{current.plate || '—'}</div>

          <button className="mt-3 w-full text-left flex items-center gap-2 rounded-2xl border border-line bg-surface2/60 px-3 py-2.5 active:scale-[0.99]" onClick={openMemoryEditor} data-testid="today-memory">
            <span className={cls('w-2 h-2 rounded-full shrink-0', memory ? 'bg-emerald' : 'bg-muted')} />
            {memory ? (
              <span className="min-w-0">
                <span className="block text-sm font-bold text-ink truncate">{[memory.model, memory.color].filter(Boolean).join(' · ') || memory.plate_display}</span>
                {memory.notes ? <span className="block text-xs text-muted truncate">📍 {memory.notes}</span> : null}
              </span>
            ) : (
              <span className="text-sm text-muted">{t('today.memory_unknown')}</span>
            )}
            <span className="ml-auto text-muted text-sm">✎</span>
          </button>

          {memory?.scratch_notes?.length ? (
            <div className="mt-2 text-xs text-danger/90 bg-danger/10 border border-danger/25 rounded-xl px-3 py-2">
              ⚠ {memory.scratch_notes.slice(-2).join(' · ')}
            </div>
          ) : null}

          {current.tags.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-3.5">
              {current.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} size="md" />)}
            </div>
          )}

          {current.note_original && (
            <div className="mt-3 rounded-2xl border border-amber/25 bg-amber/5 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber/80">{t('today.original_ko')}</div>
              <div className="text-base font-bold text-ink mt-0.5">{current.note_original}</div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan/80 mt-2">{t('today.translated')}</div>
              <div className="text-sm font-semibold text-cyan mt-0.5 min-h-[20px]">{noteTr || '…'}</div>
            </div>
          )}

          {current.manager_reply && (
            <div className="mt-3 rounded-2xl border border-cyan/40 bg-cyan/10 p-3 animate-riseIn">
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan">{t('today.manager_reply')}</div>
              <div className="text-base font-extrabold text-ink mt-0.5">{t('today.manager_said')} {current.manager_reply}</div>
              {lang !== 'ko' && replyTr && <div className="text-sm font-semibold text-cyan">{replyTr}</div>}
            </div>
          )}

          {current.status === 'cant_find' && !current.manager_reply ? (
            <div className="mt-3 text-xs text-amber">⏳ {t('today.waiting_reply')}</div>
          ) : null}

          <div className="flex items-center gap-2 mt-4 text-[11px] text-muted tabular">
            <span>⏱ {current.started_at ? t('today.started', { t: fmtClock(current.started_at) }) : t('today.not_started')}</span>
            <span>·</span>
            <span>{t('today.review_needed')}: {photos.filter((p) => p.job_id === current.id).length + pendingPhotos.filter((p) => p.job_id === current.id).length} 📷</span>
          </div>

          <div className="flex gap-2.5 mt-4">
            <button
              className="btn-primary flex-1 !min-h-[68px] text-lg font-black rounded-3xl"
              data-testid="today-done"
              onClick={markDone}
            >
              ✅ {t('today.done_next')}
            </button>
            <div className="flex flex-col gap-2">
              <button className="btn-ghost !min-h-[68px] !px-4 rounded-3xl" aria-label={t('today.camera_before')} onClick={() => beforeInput.current?.click()}>
                <span className="text-xl">📷</span>
                <span className="text-[9px] font-bold text-muted">{t('q.before')}</span>
              </button>
            </div>
            <div className="flex flex-col gap-2">
              <button className="btn-ghost !min-h-[68px] !px-4 rounded-3xl" aria-label={t('today.camera_after')} onClick={() => afterInput.current?.click()}>
                <span className="text-xl">🖼️</span>
                <span className="text-[9px] font-bold text-muted">{t('q.after')}</span>
              </button>
            </div>
          </div>
          <input ref={beforeInput} type="file" accept="image/*" capture="environment" className="hidden" data-testid="photo-before-input" onChange={(e) => { void onPhotoPicked('before', e.target.files?.[0] ?? null); e.target.value = ''; }} />
          <input ref={afterInput} type="file" accept="image/*" capture="environment" className="hidden" data-testid="photo-after-input" onChange={(e) => { void onPhotoPicked('after', e.target.files?.[0] ?? null); e.target.value = ''; }} />

          <div className="grid grid-cols-3 gap-2 mt-3">
            <button className="btn-soft !min-h-[48px] text-sm text-amber font-bold" data-testid="today-notfound" onClick={markNotFound}>⚠ {t('today.not_found')}</button>
            <button className="btn-soft !min-h-[48px] text-sm" data-testid="today-skip" onClick={() => setSkipFor(current)}>⏭ {t('today.skip')}</button>
            <button className="btn-soft !min-h-[48px] text-sm text-danger" data-testid="today-issue" onClick={() => setIssueFor(current)}>🚩 {t('today.issue')}</button>
          </div>

          {next ? (
            <button className="mt-3 w-full text-left text-xs text-muted flex items-center justify-between border-t border-line pt-3" onClick={onOpenRoute}>
              <span>
                {next.floor_code !== current.floor_code
                  ? t('today.next_hint_floor_change', { floor: next.floor_code })
                  : next.pillar_code?.[0] === current.pillar_code?.[0]
                    ? t('today.next_hint_same_zone', { zone: next.pillar_code?.[0] || '' })
                    : t('today.next_hint_same_floor', { zone: next.pillar_code?.[0] || '' })}
                <span className="ml-2 font-bold text-cyan">{next.floor_code} · {next.pillar_code} {next.plate || ''}</span>
              </span>
              <span className="text-cyan font-bold shrink-0 ml-2">{t('today.see_route')} →</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="card p-6 text-center animate-riseIn">
          <div className="text-5xl mb-2">🎉</div>
          <div className="text-2xl font-black">{t('today.shift_complete')}</div>
          <div className="text-sm text-muted mt-1">{t('today.shift_complete_sub', { done: total, pace: avgSec ? minutes(avgSec) : '—' })}</div>
        </div>
      )}

      {/* Not Found cars: manager reply banner + retry */}
      {cantFind.length > 0 && (
        <div className="mt-3 space-y-2 animate-riseIn" data-testid="cantfind-list">
          {cantFind.map((j) => (
            <CantFindCard
              key={j.id}
              job={j}
              onRetry={async () => {
                await jobEvent(j.id, { status: 'queued', started_at: null, done_at: null });
                showToast(t('route.next_car'));
              }}
            />
          ))}
        </div>
      )}

      {/* upcoming queue preview */}
      {ordered.filter((j) => j.status === 'queued' && j.id !== current?.id).length > 0 && (
        <div className="mt-4">
          <div className="label mb-2 px-1">{t('route.next_car')}</div>
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {ordered.filter((j) => j.status === 'queued' && j.id !== current?.id).slice(0, 8).map((j) => (
              <div key={j.id} className="card-flat px-3 py-2.5 min-w-[120px]">
                <div className="text-[10px] font-bold text-muted tabular">#{j.route_order}</div>
                <div className="text-sm font-extrabold text-cyan">{j.floor_code} · {j.pillar_code}</div>
                <div className="text-lg font-black tabular">{j.plate || '—'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* undo bar */}
      {undo && (
        <div className="fixed left-0 right-0 top-[64px] z-[70] flex justify-center px-4 pointer-events-none" data-testid="undo-bar">
          <div className="glass border border-emerald/40 rounded-2xl px-4 py-2.5 flex items-center gap-3 pointer-events-auto shadow-card">
            <span className="text-sm font-semibold">✓ {t('today.done_toast')}</span>
            <button
              className="btn-cyan !min-h-[36px] !px-3 !rounded-xl text-xs"
              data-testid="today-undo"
              onClick={async () => { await undoDone(undo.jobId); showToast(t('today.undo_done')); setUndo(null); }}
            >↩ {t('today.undo')}</button>
          </div>
        </div>
      )}

      <Sheet open={!!skipFor} onClose={() => setSkipFor(null)} title={t('today.skip_reason_title')}>
        <div className="grid grid-cols-1 gap-2">
          {([
            ['cars.skip_car_missing', t('today.skip_car_missing')],
            ['cars.skip_dirty', t('today.skip_dirty')],
            ['cars.skip_tight', t('today.skip_tight')],
            ['cars.skip_other', t('today.skip_other')],
          ] as const).map(([k, label]) => (
            <button key={k} className="btn-ghost justify-start !min-h-[56px] text-base" onClick={() => doSkip(k, label)}>{label}</button>
          ))}
        </div>
      </Sheet>

      <Sheet open={!!issueFor} onClose={() => setIssueFor(null)} title={t('today.issue_title')}>
        <div className="grid grid-cols-1 gap-2">
          <button className="btn-ghost justify-start !min-h-[56px] text-base text-danger" onClick={() => doIssue('scratch')}>⚠ {t('today.issue_scratch')}</button>
          <button className="btn-ghost justify-start !min-h-[56px] text-base" onClick={() => doIssue('cantwork')}>🚫 {t('today.issue_cantwork')}</button>
          <button className="btn-ghost justify-start !min-h-[56px] text-base" onClick={() => doIssue('photo')}>📷 {t('today.issue_photo')}</button>
        </div>
      </Sheet>

      <CarEditor
        open={carEdit.open}
        onClose={() => setCarEdit({ open: false, vehicle: null, plate: '' })}
        vehicle={carEdit.vehicle}
        defaultPlate={carEdit.plate}
      />

      <Sheet open={pasteOpen} onClose={() => setPasteOpen(false)} title={t('today.paste_dispatch')}>
        <ParsePanel onSaved={() => setPasteOpen(false)} />
      </Sheet>
    </div>
  );
}

function CantFindCard({ job, onRetry }: { job: Job; onRetry: () => void }) {
  const { t, lang } = useApp();
  const tr = useTranslated(job.manager_reply);
  return (
    <div className="card-flat p-3.5 border-amber/40 bg-amber/5" data-testid="cantfind-card">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="chip bg-amber/15 text-amber border border-amber/40">⚠ {t('today.not_found')}</span>
        <span className="font-extrabold text-cyan">{job.floor_code} · {job.pillar_code}</span>
        <span className="text-lg font-black tabular">{job.plate || '—'}</span>
        <button className="btn-soft !min-h-[36px] !px-3 text-xs ml-auto" onClick={onRetry}>↻ {t('route.next_car')}</button>
      </div>
      {job.manager_reply ? (
        <div className="mt-2 text-sm">
          <div className="text-[10px] font-bold uppercase tracking-wider text-cyan">{t('today.manager_reply')}</div>
          <div className="font-extrabold">{t('today.manager_said')} {job.manager_reply}</div>
          {lang !== 'ko' && tr ? <div className="text-cyan font-semibold">{tr}</div> : null}
        </div>
      ) : (
        <div className="mt-2 text-xs text-amber">⏳ {t('today.waiting_reply')}</div>
      )}
    </div>
  );
}

function findMemory(job: Job, vehicles: Vehicle[]): Vehicle | null {
  const key = job.plate_key || (job.plate || '').replace(/[^0-9]/g, '');
  if (!key) return null;
  return vehicles.find((v) => v.plate_key === key || (job.plate && v.plate_display.replace(/\s/g, '') === job.plate.replace(/\s/g, ''))) || null;
}
