import React, { useEffect, useMemo, useRef, useState } from 'react';
// Motion respects prefers-reduced-motion (global rule in styles.css).
import { Bell, Building2, Camera, Check, CheckCircle2, ChevronRight, CircleAlert, Clock, ClipboardList, CornerDownLeft, Flag, Hourglass, Image as ImageIcon, Pencil, Plus, RotateCcw, SkipForward, Timer, TriangleAlert } from 'lucide-react';
import { POPULAR_MODELS, SIZE_CLASSES, fmtEstimate, fmtTimer, inferSizeClass, jobTargetSec, sizeClassDef, workloadEstimateSec, type SizeClass } from '../../shared/workload';
import { useApp } from '../../lib/store';
import { useNow, useTranslated } from '../../lib/hooks';
import type { ChatMessage, Job, Vehicle } from '../../shared/types';
import { Empty, Sheet, TagPill } from '../../components/ui';
import { CarEditor } from '../../components/CarEditor';
import { JobEditor } from '../../components/JobEditor';
import { AddCarsSheet } from '../../components/AddCarsSheet';
import { isReturnTailJob } from '../../shared/route';
import { TAG_DEFS } from '../../shared/glossary';
import { cls, fmtClock, fmtDateLocale, minutes } from '../../lib/utils';

export function TodayTab({ onOpenRoute }: { onOpenRoute?: () => void }) {
  const app = useApp();
  const { t, lang, building, buildings, switchBuilding, shift, jobs, vehicles, photos, pendingPhotos, messages, jobEvent, undoDone, addPhoto, saveVehicle, showToast, session } = app;
  const now = useNow(15000);
  const liveNow = useNow(1000);
  const [skipFor, setSkipFor] = useState<Job | null>(null);
  const [issueFor, setIssueFor] = useState<Job | null>(null);
  const [scratchConfirmFor, setScratchConfirmFor] = useState<Job | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [editJob, setEditJob] = useState<Job | null>(null);
  const [carEdit, setCarEdit] = useState<{ open: boolean; vehicle: Partial<Vehicle> | null; plate: string }>({ open: false, vehicle: null, plate: '' });
  const [undo, setUndo] = useState<{ jobId: string } | null>(null);
  const [pulse, setPulse] = useState<string | null>(null);
  const undoTimer = useRef<number | null>(null);
  const pulseTimer = useRef<number | null>(null);
  const startedRef = useRef<Set<string>>(new Set());
  const beforeInput = useRef<HTMLInputElement>(null);
  const afterInput = useRef<HTMLInputElement>(null);

  // newest manager message that the worker hasn't dismissed yet
  const seenKey = `np.seenMsg.${session?.id || 'x'}`;
  const [seenAt, setSeenAt] = useState<number>(() => { try { return Number(localStorage.getItem(seenKey) || 0) || 0; } catch { return 0; } });
  useEffect(() => { try { setSeenAt(Number(localStorage.getItem(seenKey) || 0) || 0); } catch { /* ignore */ } }, [seenKey]);
  const banner = useMemo(() => {
    const list = messages
      .filter((m) => m.from_role === 'manager' && (!m.to_session_id || m.to_session_id === session?.id))
      .sort((a, b) => b.created_at - a.created_at);
    const latest = list[0];
    if (!latest) return null;
    if (latest.created_at <= seenAt) return null;
    if (Date.now() - latest.created_at > 8 * 3600 * 1000) return null;
    return latest;
  }, [messages, seenAt, session?.id]);
  const dismissBanner = () => {
    if (!banner) return;
    setSeenAt(banner.created_at);
    try { localStorage.setItem(seenKey, String(banner.created_at)); } catch { /* ignore */ }
  };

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
    if (shift && processed > 1) return Math.max(180, Math.round((now - shift.starts_at) / 1000 / processed));
    return null;
  }, [doneJobs, shift, processed, now]);
  const eta = avgSec && remaining > 0 ? now + remaining * avgSec : null;

  const memory = current ? findMemory(current, vehicles) : null;
  const noteTr = useTranslated(current?.note_original);
  const currentSize: SizeClass = (memory?.size_class && ['small', 'sedan', 'suv'].includes(memory.size_class)
    ? memory.size_class as SizeClass
    : inferSizeClass(memory?.model || current?.model_text || '')) as SizeClass;
  const currentTargetSec = current ? jobTargetSec(current, vehicles) : 0;
  const elapsedSec = current?.started_at ? Math.max(0, Math.floor((liveNow - current.started_at) / 1000)) : 0;
  const timerPct = currentTargetSec > 0 ? Math.min(1.25, elapsedSec / currentTargetSec) : 0;
  const workload = useMemo(() => workloadEstimateSec(jobs, vehicles), [jobs, vehicles, now]);
  const replyTr = useTranslated(current?.manager_reply);
  const next = current ? ordered.find((j) => j.id !== current.id && j.status === 'queued') : null;
  const cantFind = ordered.filter((j) => j.status === 'cant_find');
  // Zeigarnik momentum: floor progress pill (e.g. B5 · 1/3 done — 2 left)
  const floorJobs = current ? jobs.filter((j) => j.floor_code === current.floor_code) : [];
  const floorTotal = floorJobs.length;
  const floorDone = floorJobs.filter((j) => j.status === 'done').length;
  const floorLeft = floorJobs.filter((j) => j.status === 'queued' || j.status === 'in_progress' || j.status === 'cant_find').length;
  const floorPct = floorTotal > 0 ? Math.round((floorDone / floorTotal) * 100) : 0;

  useEffect(() => {
    if (!current || current.started_at || startedRef.current.has(current.id)) return;
    startedRef.current.add(current.id);
    void jobEvent(current.id, { started_at: Date.now() });
  }, [current?.id, current?.started_at, jobEvent]);

  const showUndoBar = (jobId: string) => {
    setUndo({ jobId });
    if (undoTimer.current) window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 5000);
  };

  // Pulse-to-confirm micro-interaction (subtle scale + emerald ring) when Done / Save lands.
  const triggerPulse = (key: string) => {
    setPulse(key);
    if (pulseTimer.current) window.clearTimeout(pulseTimer.current);
    pulseTimer.current = window.setTimeout(() => setPulse(null), 650);
  };

  const completeJob = async (jobId: string) => {
    triggerPulse('done');
    await jobEvent(jobId, { status: 'done', done_at: Date.now() });
    showToast(t('today.done_toast'));
    showUndoBar(jobId);
  };

  const markDone = async () => {
    if (!current) return;
    // §6.2 plate-confirm hard stop: 기스주의 cars need a 1-tap plate-suffix confirmation before Done.
    if (current.tags.includes('scratch_caution')) {
      setScratchConfirmFor(current);
      return;
    }
    await completeJob(current.id);
  };

  const markNotFound = async () => {
    if (!current) return;
    const j = current;
    await jobEvent(j.id, { status: 'cant_find', issue_note: 'not_found' }, {
      message: { kind: 'cant_find', original_text: `[${j.floor_code} ${j.pillar_code} ${j.plate || ''}] 못 찾았어요. 위치 알려주세요.`.trim(), original_lang: 'ko' },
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
      <div className="mx-auto w-full max-w-2xl px-4 pb-8 pt-4">
        <Empty
          icon={<ClipboardList size={24} />}
          title={t('today.no_shift_title')}
          sub={t('today.no_shift_sub')}
          action={<button className="btn-primary" data-testid="today-paste" onClick={() => setPasteOpen(true)}>{t('today.paste_dispatch')}</button>}
        />
        <AddCarsSheet open={pasteOpen} onClose={() => setPasteOpen(false)} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-8 pt-3">
      <h1 className="sr-only">{t('nav.today')}</h1>
      {/* live manager message banner */}
      {banner && <MessageBanner msg={banner} onDismiss={dismissBanner} />}

      {/* shift strip */}
      <div className="card mb-5 p-4 sm:p-5">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="t-micro text-ink3">{t('today.shift')}</div>
            <div className="t-headline mt-0.5 truncate">{shift ? fmtDateLocale(shift.starts_at, lang) : ''} · {building?.wash_window || '21:00–03:00'}</div>
          </div>
          <div className="shrink-0 text-right">
            <div className="num text-[28px] font-bold leading-none tracking-[-0.03em]" data-testid="today-progress">{doneCount}<span className="text-[16px] font-bold text-ink3"> / {total}</span></div>
            <div className="t-caption mt-1 text-ink2">{t('today.remaining', { n: remaining })}</div>
          </div>
        </div>
        <div className="bar mt-3"><i style={{ width: `${total ? Math.round((doneCount / total) * 100) : 0}%` }} /></div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="chip bg-accentSoft text-accent"><Clock size={12} /> {t('today.pace', { n: avgSec ? minutes(avgSec) : '—' })}</span>
          <span className="chip bg-inset text-ink2">{t('today.par', { n: 13.8 })}</span>
          {eta ? <span className="chip bg-routeSoft text-route"><CheckCircle2 size={12} /> {t('today.eta', { t: fmtClock(eta) })}</span> : null}
        </div>
        <div className="mt-2.5 flex items-center gap-2 rounded-[14px] border border-hairline bg-inset px-3 py-2" data-testid="workload-estimate" data-seconds={workload.seconds}>
          <Timer size={14} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] font-bold leading-tight">{t('today.workload', { est: fmtEstimate(workload.seconds, lang) })}</div>
            <div className="t-caption text-ink2">{t('today.workload_sub', { n: workload.remaining })}</div>
          </div>
        </div>
      </div>

      {/* multi-building quick switch — one night across 2–3 complexes */}
      {buildings.length > 1 && (
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none" data-testid="building-quick-switch">
          <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-bold text-ink3"><Building2 size={12} /> {t('bld.quick_switch')}</span>
          {buildings.map((b) => {
            const on = b.slug === building?.slug;
            return (
              <button key={b.slug} type="button" data-testid={`building-chip-${b.slug}`} onClick={() => { if (!on) void switchBuilding(b.slug); }} className={cls('tap min-h-[44px] shrink-0 rounded-full border px-3 py-1.5 text-[11.5px] font-bold', on ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')}>
                {b.name_ko || b.name}
              </button>
            );
          })}
        </div>
      )}

      {/* v3.0.14 — always-visible multi-batch append entry (boss sends cars in several batches per night) */}
      <button
        type="button"
        className="mb-4 flex w-full items-center justify-center gap-2 rounded-card border border-dashed border-accent/55 bg-accentSoft/60 px-4 text-[14px] font-bold text-accent tap"
        style={{ minHeight: 52 }}
        data-testid="today-add-cars"
        onClick={() => setPasteOpen(true)}
      >
        <Plus size={16} /> {t('today.add_cars')}
        <span className="text-[11.5px] font-semibold text-ink2">· {t('today.paste_append')}</span>
      </button>

      {current ? (
        <div className="hero relative overflow-hidden p-5" data-testid="today-hud">
          <div className="relative flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-accent">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" /> {t('today.next')}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="num t-caption font-bold text-ink3">{t('today.job_of', { n: current.route_order })} · {total}</span>
              <button
                type="button"
                data-testid="today-edit-car"
                aria-label={t('today.edit_car')}
                onClick={() => setEditJob(current)}
                className="tap inline-flex min-h-[44px] items-center gap-1 rounded-full border border-hairline bg-card px-3 text-[12px] font-bold text-ink2"
              >
                <Pencil size={12} /> {t('common.edit')}
              </button>
            </span>
          </div>

          <div className="relative mt-2 flex flex-wrap items-end gap-2.5">
            <span className="num text-[38px] font-bold leading-none tracking-[-0.04em] text-route sm:text-[44px]" data-testid="today-pillar">{current.floor_code} · {current.pillar_code}</span>
            {current.needs_review ? <span className="chip chip-warn mb-0.5">{t('today.review_needed')}</span> : null}
          </div>
          <div className="num relative mt-1 text-[58px] font-bold leading-[0.95] tracking-[-0.05em] sm:text-[66px]" data-testid="today-plate">{current.plate || '—'}</div>

          <button className="relative mt-3 flex w-full items-center gap-2.5 rounded-[16px] border border-hairline bg-card/80 px-3 py-2.5 text-left tap" onClick={openMemoryEditor} data-testid="today-memory" data-allow-wrap="true">
            <span className={cls('h-2 w-2 shrink-0 rounded-full', memory ? 'bg-accent' : 'bg-ink3')} />
            {memory ? (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold">{memory.model}{memory.color ? ` · ${memory.color}` : ''}</span>
                {memory.notes ? <span className="t-caption block truncate text-ink2">{memory.notes}</span> : null}
              </span>
            ) : (
              <span className="t-secondary flex-1 text-ink2">{t('today.memory_unknown')}</span>
            )}
            <Pencil size={14} className="shrink-0 text-ink3" />
          </button>

          {memory?.scratch_notes?.length ? (
            <div className="relative mt-2 flex items-start gap-2 rounded-[14px] border border-bad/25 bg-badSoft px-3 py-2 text-[12.5px] font-semibold text-bad">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" />
              <span>{memory.scratch_notes.slice(-2).join(' · ')}</span>
            </div>
          ) : null}

          {current.tags.length > 0 && (
            <div className="relative mt-3 flex flex-wrap gap-1.5">
              {current.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} size="md" />)}
              {isReturnTailJob(current) && <span className="chip chip-warn" data-testid="tail-chip"><CornerDownLeft size={12} /> {t('route.tail_label')}</span>}
            </div>
          )}
          {current.tags.length === 0 && isReturnTailJob(current) && (
            <div className="relative mt-3"><span className="chip chip-warn" data-testid="tail-chip"><CornerDownLeft size={12} /> {t('route.tail_label')}</span></div>
          )}
          {isReturnTailJob(current) && (
            <div className="relative mt-1.5 text-[11.5px] font-semibold text-warn">{t('route.tail_hint')}</div>
          )}

          {current.note_original && (
            <div className="relative mt-3 rounded-[16px] border border-warn/25 bg-card/70 p-3">
              <div className="t-micro text-warn">{t('today.original_ko')}</div>
              <div className="mt-0.5 text-[16px] font-bold" lang="ko">{current.note_original}</div>
              <div className="t-micro mt-2.5 text-route">{t('today.translated')}</div>
              <div className="mt-0.5 min-h-[20px] text-[14px] font-semibold text-ink">{noteTr || '…'}</div>
            </div>
          )}

          {current.manager_reply && (
            <div className="relative mt-3 animate-riseIn rounded-[16px] border border-route/35 bg-routeSoft p-3">
              <div className="t-micro text-route">{t('today.manager_reply')}</div>
              <div className="mt-0.5 text-[15px] font-bold">{t('today.manager_said')} <span lang="ko">{current.manager_reply}</span></div>
              {lang === 'uz' && replyTr && <div className="mt-0.5 text-[13.5px] font-semibold text-route">{replyTr}</div>}
            </div>
          )}

          {current.status === 'cant_find' && !current.manager_reply ? (
            <div className="relative mt-3 flex items-center gap-1.5 text-[12.5px] font-semibold text-warn"><Hourglass size={12} /> {t('today.waiting_reply')}</div>
          ) : null}

          {/* live per-car timer (compared against target time for its size) */}
          <div className="relative mt-3 rounded-[16px] border border-hairline bg-card/80 p-3" data-testid="today-timer" data-elapsed={elapsedSec} data-target={currentTargetSec}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="t-micro text-ink3">{t('today.timer')}</span>
                <span className={cls('num text-[26px] font-bold leading-none tabular tracking-[-0.02em]', timerPct >= 1 ? 'text-bad' : timerPct >= 0.8 ? 'text-warn' : 'text-accent')}>{current.started_at ? fmtTimer(elapsedSec) : '00:00'}</span>
              </div>
              <div className="text-right">
                <div className="t-caption font-bold text-ink2">{t('today.target', { t: fmtTimer(currentTargetSec) })}</div>
                <div className="t-caption text-ink3">{sizeClassDef(currentSize)[lang === 'ko' ? 'ko' : 'uz']} · {sizeClassDef(currentSize).range}</div>
              </div>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-inset">
              <div className={cls('h-full rounded-full transition-[width] duration-300', timerPct >= 1 ? 'bg-bad' : timerPct >= 0.8 ? 'bg-warn' : 'bg-accent')} style={{ width: `${Math.min(100, timerPct * 100)}%` }} />
            </div>
            {timerPct >= 1 && <div className="mt-1.5 flex items-center gap-1 text-[11.5px] font-bold text-bad"><Timer size={12} /> {t('today.overtime')} · +{fmtTimer(elapsedSec - currentTargetSec)}</div>}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-ink2">
              <span className="inline-flex items-center gap-1"><Camera size={12} /> {photos.filter((p) => p.job_id === current.id).length + pendingPhotos.filter((p) => p.job_id === current.id).length}</span>
              <span className="ml-auto" />
            </div>
          </div>

          {/* 1-tap vehicle size & model chips → Car Memory + workload estimate */}
          <div className="relative mt-2.5 rounded-[16px] border border-hairline bg-card/80 p-3" data-testid="today-size-block">
            <div className="t-micro mb-1.5 text-ink3">{t('today.size_title')}</div>
            <div className="grid grid-cols-3 gap-1.5">
              {SIZE_CLASSES.map((s) => {
                const on = currentSize === s.key;
                return (
                  <button
                    key={s.key}
                    type="button"
                    data-testid={`today-size-${s.key}`}
                    data-allow-wrap="true"
                    aria-pressed={on}
                    onClick={async () => {
                      const key = memory?.plate_key || current.plate_key || (current.plate || '').replace(/[^0-9]/g, '');
                      if (!key) return;
                      triggerPulse(`size-${s.key}`);
                      await saveVehicle({
                        ...(memory?.id ? { id: memory.id } : {}),
                        plate_display: memory?.plate_display || current.plate || key,
                        plate_key: key,
                        model: memory?.model || current.model_text || '',
                        color: memory?.color || '',
                        notes: memory?.notes || '',
                        size_class: s.key,
                      });
                      showToast(t('today.size_saved'));
                    }}
                    className={cls('tap min-h-[44px] rounded-[12px] border px-1.5 py-2 text-center text-[11px] font-bold leading-tight', on ? 'border-accent bg-accent text-accent-fg' : 'border-hairline bg-inset text-ink', pulse === `size-${s.key}` && 'np-confirm')}
                  >
                    <span className="block">{lang === 'ko' ? s.ko : s.uz}</span>
                    <span className={cls('block text-[9.5px] font-semibold', on ? 'text-accent-fg' : 'text-ink2')}>{s.range}</span>
                  </button>
                );
              })}
            </div>
            <div className="t-micro mb-1.5 mt-2.5 text-ink3">{t('today.popular_models')}</div>
            <div className="flex flex-wrap gap-1.5">
              {POPULAR_MODELS.map((m, i) => {
                const on = (memory?.model || current.model_text || '') === m;
                return (
                  <button
                    key={m}
                    type="button"
                    data-testid={`today-model-${i}`}
                    onClick={async () => {
                      const key = memory?.plate_key || current.plate_key || (current.plate || '').replace(/[^0-9]/g, '');
                      if (!key) return;
                      triggerPulse(`model-${i}`);
                      await saveVehicle({
                        ...(memory?.id ? { id: memory.id } : {}),
                        plate_display: memory?.plate_display || current.plate || key,
                        plate_key: key,
                        model: m,
                        color: memory?.color || '',
                        notes: memory?.notes || '',
                        size_class: memory?.size_class || inferSizeClass(m),
                      });
                      showToast(t('today.size_saved'));
                    }}
                    aria-pressed={on}
                    className={cls('tap min-h-[44px] rounded-full border px-3 py-1.5 text-[11.5px] font-bold', on ? 'border-route bg-routeSoft text-route' : 'border-hairline bg-inset text-ink2', pulse === `model-${i}` && 'np-confirm')}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="relative mt-4 flex gap-2">
            <button className={cls('btn-primary min-h-[64px] flex-1 whitespace-nowrap text-[18px] font-bold', pulse === 'done' && 'np-confirm')} data-testid="today-done" onClick={markDone}>
              <Check size={20} /> {t('today.done_next')}
            </button>
            <button className="tap grid min-h-[64px] w-[58px] shrink-0 place-items-center rounded-btn border border-hairline bg-card text-ink2" aria-label={t('today.camera_before')} onClick={() => beforeInput.current?.click()} data-testid="today-photo-before">
              <Camera size={20} />
            </button>
            <button className="tap grid min-h-[64px] w-[58px] shrink-0 place-items-center rounded-btn border border-hairline bg-card text-ink2" aria-label={t('today.camera_after')} onClick={() => afterInput.current?.click()} data-testid="today-photo-after">
              <ImageIcon size={20} />
            </button>
          </div>
          <input ref={beforeInput} type="file" accept="image/*" capture="environment" className="hidden" data-testid="photo-before-input" onChange={(e) => { void onPhotoPicked('before', e.target.files?.[0] ?? null); e.target.value = ''; }} />
          <input ref={afterInput} type="file" accept="image/*" capture="environment" className="hidden" data-testid="photo-after-input" onChange={(e) => { void onPhotoPicked('after', e.target.files?.[0] ?? null); e.target.value = ''; }} />

          {/* Zeigarnik #10302 — subtle next-car preview right under Done → Next */}
          {next && (
            <div className="relative mt-2.5 flex items-center justify-center gap-1.5 text-center text-[12px] font-semibold text-ink2 animate-riseIn" data-testid="today-next-preview">
              <span>{t('today.next_preview_label')}:</span>
              <span className="num font-bold text-route" data-testid="today-next-preview-value">{next.floor_code} · {next.pillar_code} ({next.plate || '—'})</span>
            </div>
          )}

          {/* crisp floor-progress pill — natural momentum to finish the floor */}
          {current && floorTotal > 0 && (
            <div className="relative mt-2.5 flex justify-center">
              <div
                className="inline-flex items-center gap-2 rounded-full border border-route/25 bg-routeSoft px-3 py-1.5 text-[11.5px] font-bold text-route"
                data-testid="today-floor-progress"
                data-floor={current.floor_code}
                data-done={floorDone}
                data-total={floorTotal}
                data-left={floorLeft}
              >
                <span className="inline-block h-1.5 w-12 overflow-hidden rounded-full bg-route/20" aria-hidden>
                  <span className="block h-full rounded-full bg-route transition-[width] duration-300" style={{ width: `${floorPct}%` }} />
                </span>
                <span className="num">
                  {floorLeft > 0
                    ? t('today.floor_progress', { floor: current.floor_code, done: floorDone, total: floorTotal, left: floorLeft })
                    : t('today.floor_progress_all_done', { floor: current.floor_code, done: floorDone, total: floorTotal })}
                </span>
              </div>
            </div>
          )}

          <div className="relative mt-2.5 grid grid-cols-3 gap-2">
            <button className="btn-quiet min-h-[44px] px-2 text-[13px] text-warn" data-testid="today-notfound" onClick={markNotFound}><CircleAlert size={14} /> {t('today.not_found')}</button>
            <button className="btn-quiet min-h-[44px] px-2 text-[13px]" data-testid="today-skip" onClick={() => setSkipFor(current)}><SkipForward size={14} /> {t('today.skip')}</button>
            <button className="btn-quiet min-h-[44px] px-2 text-[13px] text-bad" data-testid="today-issue" onClick={() => setIssueFor(current)}><Flag size={14} /> {t('today.issue')}</button>
          </div>

          {next ? (
            <button data-testid="today-see-route" className="relative mt-3.5 flex min-h-[44px] w-full items-center justify-between gap-2 border-t border-hairline pt-3 text-left text-[12px] text-ink2" data-allow-wrap="true" onClick={onOpenRoute}>
              <span className="min-w-0 flex-1 text-left leading-snug">
                {next.floor_code !== current.floor_code
                  ? t('today.next_hint_floor_change', { floor: next.floor_code })
                  : next.pillar_code?.[0] === current.pillar_code?.[0]
                    ? t('today.next_hint_same_zone', { zone: next.pillar_code?.[0] || '' })
                    : t('today.next_hint_same_floor', { zone: next.pillar_code?.[0] || '' })}
                <span className="ml-2 font-bold text-route">{next.floor_code} · {next.pillar_code} {next.plate || ''}</span>
              </span>
              <span className="shrink-0 font-bold text-accent">{t('today.see_route')} <ChevronRight size={12} className="inline" /></span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="card animate-riseIn p-6 text-center" data-testid="today-complete-card">
          <div className="mx-auto mb-2 grid h-14 w-14 place-items-center rounded-full bg-accentSoft text-accent"><CheckCircle2 size={24} /></div>
          <div className="text-[22px] font-bold">{t('today.shift_complete')}</div>
          <div className="t-secondary mt-1 text-ink2">{t('today.shift_complete_sub', { done: total, pace: avgSec ? minutes(avgSec) : '—' })}</div>
          <button
            type="button"
            className="btn-primary mx-auto mt-4 w-full max-w-[340px] !min-h-[52px] whitespace-nowrap text-[15px] font-bold"
            data-testid="today-add-cars-complete"
            onClick={() => setPasteOpen(true)}
          >
            <Plus size={16} /> {t('today.add_cars')}
          </button>
          <p className="t-caption mx-auto mt-2 max-w-[320px] text-ink2" data-testid="today-add-cars-hint">{t('today.add_cars_hint')}</p>
        </div>
      )}

      {cantFind.length > 0 && (
        <div className="mt-3 space-y-2 animate-riseIn" data-testid="cantfind-list">
          {cantFind.map((j) => (
            <CantFindCard key={j.id} job={j} onRetry={async () => { await jobEvent(j.id, { status: 'queued', started_at: null, done_at: null }); showToast(t('route.next_car')); }} onEdit={() => setEditJob(j)} />
          ))}
        </div>
      )}

      {ordered.filter((j) => j.status === 'queued' && j.id !== current?.id).length > 0 && (
        <div className="mt-5">
          <div className="t-micro mb-2 px-1 text-ink3">{t('route.next_car')}</div>
          <div className="flex gap-2 overflow-x-auto scrollbar-none pb-1">
            {ordered.filter((j) => j.status === 'queued' && j.id !== current?.id).slice(0, 8).map((j) => (
              <button
                key={j.id}
                type="button"
                data-testid={`today-upcoming-${j.id}`}
                onClick={() => setEditJob(j)}
                className="card min-w-[124px] px-3 py-2.5 text-left tap"
              >
                <div className="num t-caption font-bold text-ink3">#{j.route_order}</div>
                <div className="num text-[13px] font-bold text-route">{j.floor_code} · {j.pillar_code}</div>
                <div className="num text-[19px] font-bold">{j.plate || '—'}</div>
                {j.tags.length > 0 && <div className="t-caption mt-0.5 truncate text-ink3">{j.tags.map((tg) => TAG_DEFS[tg]?.ko || '').filter(Boolean).slice(0, 2).join(' · ')}</div>}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* v3.0.14 — every car of today's shift, tappable to edit (floor, bay, plate, tags, status, delete) */}
      <div className="mt-5" data-testid="today-all-cars">
        <div className="t-micro mb-2 px-1 text-ink3">{t('today.all_cars')} · {total}</div>
        <div className="card divide-y divide-hairline p-1">
          {ordered.map((j) => (
            <button
              key={j.id}
              type="button"
              data-testid={`today-car-row-${j.id}`}
              onClick={() => setEditJob(j)}
              className="tap flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left"
              style={{ minHeight: 48 }}
            >
              <span className={cls('h-2.5 w-2.5 shrink-0 rounded-full', j.status === 'done' ? 'bg-good' : j.status === 'issue' ? 'bg-bad' : j.status === 'cant_find' ? 'bg-warn' : j.id === current?.id ? 'bg-accent' : 'bg-ink3')} />
              <span className="num w-14 shrink-0 text-[13px] font-bold text-route">{j.floor_code} · {j.pillar_code}</span>
              <span className="num flex-1 truncate text-[16px] font-bold">{j.plate || '—'}</span>
              <span className="flex gap-1">
                {j.tags.slice(0, 3).map((tg) => (
                  <span key={tg} className={cls('h-2 w-2 rounded-full', tg === 'scratch_caution' || tg === 'extra_care' ? 'bg-bad' : tg === 'wax' ? 'bg-warn' : 'bg-route')} />
                ))}
              </span>
              <span className="t-caption shrink-0 text-ink3">{t(`job.st_${j.status}` as any)}</span>
              <Pencil size={13} className="shrink-0 text-ink3" />
            </button>
          ))}
        </div>
      </div>

      {undo && (
        <div className="pointer-events-none fixed inset-x-0 top-[64px] z-[70] flex justify-center px-4" data-testid="undo-bar">
          <div className="glassbar pointer-events-auto flex items-center gap-3 rounded-2xl border border-accent/40 px-4 py-2.5 shadow-pill">
            <span className="inline-flex items-center gap-1 text-[13px] font-semibold"><Check size={14} className="text-accent" /> {t('today.done_toast')}</span>
            <button className="btn-ghost !min-h-[44px] !px-3 text-[12px]" data-testid="today-undo" onClick={async () => { await undoDone(undo.jobId); showToast(t('today.undo_done')); setUndo(null); }}>
              <RotateCcw size={12} /> {t('today.undo')}
            </button>
          </div>
        </div>
      )}

      <Sheet open={!!skipFor} onClose={() => setSkipFor(null)} title={t('today.skip_reason_title')}>
        <div className="grid grid-cols-1 gap-2">
          {([
            ['skip_car_missing', t('today.skip_car_missing')],
            ['skip_dirty', t('today.skip_dirty')],
            ['skip_tight', t('today.skip_tight')],
            ['skip_other', t('today.skip_other')],
          ] as const).map(([k, label]) => (
            <button key={k} className="btn-quiet justify-start text-[15px]" onClick={() => doSkip(k, label)}>{label}</button>
          ))}
        </div>
      </Sheet>

      <Sheet open={!!issueFor} onClose={() => setIssueFor(null)} title={t('today.issue_title')}>
        <div className="grid grid-cols-1 gap-2">
          <button className="btn-quiet justify-start text-[15px] text-bad" onClick={() => doIssue('scratch')}><TriangleAlert size={16} /> {t('today.issue_scratch')}</button>
          <button className="btn-quiet justify-start text-[15px]" onClick={() => doIssue('cantwork')}><CircleAlert size={16} /> {t('today.issue_cantwork')}</button>
          <button className="btn-quiet justify-start text-[15px]" onClick={() => doIssue('photo')}><Camera size={16} /> {t('today.issue_photo')}</button>
        </div>
      </Sheet>

      {/* §6.2 기스주의 plate-confirm hard stop — one thumb, one tap, wrong car never washed at 2 AM */}
      <Sheet open={!!scratchConfirmFor} onClose={() => setScratchConfirmFor(null)} title={t('today.scratch_confirm_title')}>
        {scratchConfirmFor && (
          <div data-testid="scratch-confirm-sheet">
            <div className="num text-[46px] font-bold leading-none text-bad" data-testid="scratch-confirm-plate">
              {scratchConfirmFor.plate || scratchConfirmFor.pillar_code}
            </div>
            <p className="t-secondary pretty mt-2 text-ink2">
              {t('today.scratch_confirm_body', { plate: scratchConfirmFor.plate || scratchConfirmFor.pillar_code })}
            </p>
            <div className="num mt-2 text-[14px] font-bold text-route">{scratchConfirmFor.floor_code} · {scratchConfirmFor.pillar_code}</div>
            {scratchConfirmFor.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">{scratchConfirmFor.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}</div>
            )}
            <button
              type="button"
              className="btn-primary mt-4 min-h-[64px] text-[17px] font-bold"
              data-testid="scratch-confirm-ok"
              onClick={async () => { const j = scratchConfirmFor; setScratchConfirmFor(null); await completeJob(j.id); }}
            >
              <Check size={18} /> {t('today.scratch_confirm_ok')}
            </button>
            <button type="button" className="btn-quiet mt-2 w-full" data-testid="scratch-confirm-cancel" onClick={() => setScratchConfirmFor(null)}>
              {t('common.cancel')}
            </button>
          </div>
        )}
      </Sheet>

      <CarEditor open={carEdit.open} onClose={() => setCarEdit({ open: false, vehicle: null, plate: '' })} vehicle={carEdit.vehicle} defaultPlate={carEdit.plate} />
      <JobEditor open={!!editJob} onClose={() => setEditJob(null)} job={editJob} />

      <AddCarsSheet open={pasteOpen} onClose={() => setPasteOpen(false)} />
    </div>
  );
}

/** Live message banner — Korean original always shown, Uzbek translation below. */
export function MessageBanner({ msg, onDismiss }: { msg: ChatMessage; onDismiss: () => void }) {
  const { t, lang, showToast } = useApp();
  const uz = msg.translations?.uz || '';
  const ko = msg.translations?.ko || (msg.original_lang === 'ko' ? msg.original_text : '');
  return (
    <div className="mb-3 animate-riseIn rounded-card border border-accent/40 bg-accentSoft p-3.5 shadow-pill" data-testid="msg-banner">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-white"><Bell size={14} /></span>
        <div className="min-w-0 flex-1">
          <div className="t-micro text-accent">{msg.kind === 'new_car' ? t('msg.new_car') : t('msg.banner')} · {msg.from_name}</div>
          <div className="num t-caption text-ink3">{fmtClock(msg.created_at)}</div>
        </div>
        <button className="btn-ghost shrink-0 !min-h-[44px] text-[12px]" data-testid="msg-banner-dismiss" onClick={() => { onDismiss(); showToast(t('msg.dismiss')); }}>{t('msg.dismiss')}</button>
      </div>
      {ko ? <div className="mt-2 text-[16px] font-bold leading-snug" lang="ko" data-testid="msg-banner-ko">{ko}</div> : null}
      {lang === 'uz' && uz && uz !== ko ? <div className="mt-1 text-[14px] font-semibold text-ink" data-testid="msg-banner-uz">{uz}</div> : null}
      {lang === 'ko' && uz ? <div className="mt-1 text-[13px] font-medium text-ink2" data-testid="msg-banner-uz">{uz}</div> : null}
    </div>
  );
}

function CantFindCard({ job, onRetry, onEdit }: { job: Job; onRetry: () => void; onEdit?: () => void }) {
  const { t, lang } = useApp();
  const tr = useTranslated(job.manager_reply);
  return (
    <div className="card border-warn/30 bg-warn/5 p-3.5" data-testid="cantfind-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip chip-warn">{t('today.not_found')}</span>
        <span className="num font-bold text-route">{job.floor_code} · {job.pillar_code}</span>
        <span className="num text-[17px] font-bold">{job.plate || '—'}</span>
        <button className="btn-quiet ml-auto !min-h-[44px] !px-3 text-[12px]" onClick={onRetry}><RotateCcw size={12} /> {t('route.next_car')}</button>
        {onEdit && <button className="btn-quiet !min-h-[44px] !px-3 text-[12px]" data-testid="cantfind-edit" onClick={onEdit}><Pencil size={12} /> {t('common.edit')}</button>}
      </div>
      {job.manager_reply ? (
        <div className="mt-2 text-[13px]">
          <div className="t-micro text-route">{t('today.manager_reply')}</div>
          <div className="font-bold">{t('today.manager_said')} <span lang="ko">{job.manager_reply}</span></div>
          {lang === 'uz' && tr ? <div className="font-semibold text-route">{tr}</div> : null}
        </div>
      ) : (
        <div className="mt-2 flex items-center gap-1.5 text-[12px] font-semibold text-warn"><Hourglass size={12} /> {t('today.waiting_reply')}</div>
      )}
    </div>
  );
}

function findMemory(job: Job, vehicles: Vehicle[]): Vehicle | null {
  const key = job.plate_key || (job.plate || '').replace(/[^0-9]/g, '');
  if (!key) return null;
  return vehicles.find((v) => v.plate_key === key || (job.plate && v.plate_display.replace(/\s/g, '') === job.plate.replace(/\s/g, ''))) || null;
}
