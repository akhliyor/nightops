import type { Job, Lang, Vehicle } from './types';
import { TAG_DEFS } from './glossary';

/** Worker car-size classes + target wash time (used for the live per-car timer and workload estimate). */
export type SizeClass = 'small' | 'sedan' | 'suv';

export interface SizeClassDef {
  key: SizeClass;
  ko: string;
  uz: string;
  range: string;
  target_sec: number;
}

export const SIZE_CLASSES: SizeClassDef[] = [
  { key: 'small', ko: '경차·소형', uz: 'Kichik·kompakt', range: '5–10m', target_sec: 8 * 60 },
  { key: 'sedan', ko: '세단', uz: 'Sedan', range: '10–15m', target_sec: 12 * 60 },
  { key: 'suv', ko: 'SUV·대형', uz: 'SUV·katta', range: '15–20m', target_sec: 17 * 60 },
];

/** Popular Korean car models for 1-tap chips. */
export const POPULAR_MODELS = ['BMW 5', '그랜저', 'GV80', '카니발', '테슬라 Model Y'];

export function sizeClassDef(key?: string | null): SizeClassDef {
  return SIZE_CLASSES.find((s) => s.key === key) || SIZE_CLASSES[1];
}

export function sizeClassLabel(key: string | null | undefined, lang: Lang): string {
  const def = sizeClassDef(key);
  return lang === 'ko' ? def.ko : def.uz;
}

/** Guess a size class from a free-text model name when none was saved. */
export function inferSizeClass(model?: string | null): SizeClass {
  const m = String(model || '').toLowerCase();
  if (!m) return 'sedan';
  if (/gv80|gv70|카니발|carnival|suv|tesla\s*y|model\s*y|싼타페|쏘렌토|팰리세이드|투싼|스포티지|렉스턴|트래버스|gls|gle|x5|x7|팰리세이드/.test(m)) return 'suv';
  if (/모닝|스파크|캐스퍼|아반떼|k3|ride|레이|소형|경차|mini|smart/.test(m)) return 'small';
  return 'sedan';
}

/** Target wash seconds for a job: its car's size class + tag extras. */
export function jobTargetSec(job: Pick<Job, 'tags' | 'plate_key' | 'plate'> & { model_text?: string | null }, vehicles?: Vehicle[]): number {
  const key = job.plate_key || (job.plate || '').replace(/[^0-9]/g, '');
  const v = key ? (vehicles || []).find((x) => x.plate_key === key) : undefined;
  const cls = v?.size_class && ['small', 'sedan', 'suv'].includes(v.size_class)
    ? (v.size_class as SizeClass)
    : inferSizeClass(v?.model || job.model_text);
  const base = sizeClassDef(cls).target_sec;
  const extra = (job.tags || []).reduce((a, t) => a + (TAG_DEFS[t]?.extra_sec || 0), 0);
  return base + extra;
}

/** Estimate total remaining wash time for the queued/current jobs (seconds). */
export function workloadEstimateSec(jobs: Job[], vehicles?: Vehicle[]): { seconds: number; remaining: number; hours: number; minutes: number } {
  const remainingJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'in_progress');
  let seconds = 0;
  for (const j of remainingJobs) {
    // Subtract time already spent on the in-progress car
    let est = jobTargetSec(j, vehicles);
    if (j.status === 'in_progress' && j.started_at) {
      const spent = Math.max(0, Math.round((Date.now() - j.started_at) / 1000));
      est = Math.max(60, est - spent);
    }
    seconds += est;
  }
  // 10% walking buffer between cars
  seconds = Math.round(seconds * 1.1);
  return { seconds, remaining: remainingJobs.length, hours: Math.floor(seconds / 3600), minutes: Math.round((seconds % 3600) / 60) };
}

/** mm:ss timer string */
export function fmtTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

/** "3h 40m" style label */
export function fmtEstimate(seconds: number, lang: Lang): string {
  const totalMin = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (lang === 'ko') return h > 0 ? `약 ${h}시간 ${m}분` : `약 ${m}분`;
  return h > 0 ? `~${h} soat ${m} daq` : `~${m} daq`;
}
