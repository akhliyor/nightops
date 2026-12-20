import React, { useEffect, useMemo, useState } from 'react';
// Motion respects prefers-reduced-motion (global rule in styles.css).
import { Building2, CheckCircle2, ChevronRight, FileText, Layers, Merge } from 'lucide-react';
import { useApp } from '../../lib/store';
import { ParsePanel } from '../../components/ParsePanel';
import { TagPill } from '../../components/ui';
import { WorkerPickChip } from '../../components/WorkerBadge';
import { teamApi } from '../../lib/api';
import { cls, fmtDateLocale } from '../../lib/utils';

const KO_CHIPS = ['기스주의', 'Wax 세차', '전체유리', '하단 신경', '휠 집중', '스티커', '실내 포함']; 

const MERGE_SAMPLE = `5층 -> 이거하고 1층 go
5층 D12 9090 기스주의
1층 C07 5512 Wax 세차`;

export function DispatchTab({ onDispatched }: { onDispatched?: () => void }) {
  const { t, lang, session, shift, jobs, building, buildings, switchBuilding, mergeDispatch, showToast } = useApp();
  const [mergeText, setMergeText] = useState('');
  const [merging, setMerging] = useState(false);
  const [mergeResult, setMergeResult] = useState<{ added_count: number; unresolved: string[] } | null>(null);
  const [workers, setWorkers] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [mergeWorkerId, setMergeWorkerId] = useState('');

  useEffect(() => {
    if (!session || session.token === 'local') return;
    (async () => {
      try {
        const data = await teamApi(session.token);
        const list = (data?.members || []).filter((m: any) => m.role === 'worker' || (data?.members || []).length === 1);
        setWorkers(list.map((m: any) => ({ id: m.id, name: m.name, role: m.role })));
      } catch { /* ignore */ }
    })();
  }, [session, shift?.id]);

  const appendChip = (label: string) => {
    setMergeText((prev) => {
      const line = prev.split('\n');
      const last = line.length ? line[line.length - 1] : '';
      if (last.trim()) {
        line[line.length - 1] = last.includes(label) ? last : `${last.trimEnd()} ${label}`;
        return line.join('\n');
      }
      if (prev.includes(label)) return prev;
      return prev ? `${prev}${prev.endsWith('\n') ? '' : '\n'}${label}` : label;
    });
  };

  const summary = useMemo(() => {
    const done = jobs.filter((j) => j.status === 'done').length;
    const tags = new Set<string>();
    jobs.forEach((j) => j.tags.forEach((x) => tags.add(x)));
    const floors = [...new Set(jobs.map((j) => j.floor_code))].sort();
    return { total: jobs.length, done, tags: [...tags].slice(0, 6), floors };
  }, [jobs]);

  const submitMerge = async () => {
    if (!shift || !mergeText.trim() || merging) return;
    setMerging(true);
    setMergeResult(null);
    try {
      const res = await mergeDispatch(shift.id, mergeText.trim(), mergeWorkerId || null);
      setMergeResult(res);
      if (res.added_count > 0) {
        showToast(t('merge.done_toast'));
        setMergeText('');
      } else {
        showToast(t('merge.none'));
      }
    } catch (e: any) {
      showToast(e?.message || t('merge.none'));
    } finally { setMerging(false); }
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-3">
      <div className="mb-3">
        <h1 className="text-[22px] font-bold tracking-[-0.03em]">{t('disp.title')}</h1>
        <p className="t-caption leading-relaxed text-ink2">{t('disp.sub')}</p>
      </div>

      {buildings.length > 1 && (
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none" data-testid="dispatch-building-switch">
          <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-bold text-ink3"><Building2 size={12} /> {t('bld.quick_switch')}</span>
          {buildings.map((b) => {
            const on = b.slug === building?.slug;
            return (
              <button key={b.slug} type="button" data-testid={`dispatch-building-${b.slug}`} onClick={() => { if (!on) void switchBuilding(b.slug); }} className={cls('tap shrink-0 rounded-full border px-3 py-1.5 text-[11.5px] font-bold', on ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')}>
                {b.name_ko || b.name}
              </button>
            );
          })}
        </div>
      )}

      {shift && jobs.length > 0 && (
        <div className="card mb-5 border-accent/30 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="t-micro text-ink3">{t('disp.today_shift')}</div>
              <div className="t-headline mt-0.5 leading-snug">{fmtDateLocale(shift.starts_at, lang)} · {building?.name_ko || building?.name}</div>
            </div>
            <span className={cls('chip shrink-0', shift.status === 'closed' ? 'chip-grey' : 'chip-good')}>{shift.status}</span>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="chip bg-accentSoft text-accent">{t('disp.summary_cars', { n: summary.total })}</span>
            <span className="chip bg-routeSoft text-route">{t('live.done')} {summary.done}</span>
            <span className="t-caption text-ink3">{summary.floors.join(' · ')}</span>
          </div>
          {summary.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">{summary.tags.map((tg) => <TagPill key={tg} tag={tg as any} lang={lang} />)}</div>
          )}

          {/* incremental merge — append new cars mid-shift without touching completed ones */}
          <div className="mt-4 rounded-[18px] border border-route/30 bg-routeSoft/60 p-3.5" data-testid="merge-panel">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-route text-white"><Merge size={14} /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-bold">{t('merge.title')}</div>
                <div className="t-caption text-ink2">{t('merge.keep_note')}</div>
              </div>
            </div>
            <p className="t-caption mt-2 leading-relaxed text-ink2">{t('merge.sub')}</p>
            <div className="mt-2 flex flex-wrap gap-1.5" data-testid="merge-ko-chips">
              {KO_CHIPS.map((label) => (
                <button
                  key={label}
                  type="button"
                  data-testid={`merge-ko-chip-${label}`}
                  onClick={() => appendChip(label)}
                  className="min-h-[44px] rounded-full border border-hairline bg-card px-3 py-1.5 text-[12px] font-bold text-ink2 tap"
                >{label}</button>
              ))}
            </div>
            {workers.length > 0 && (
              <div className="mt-2.5" data-testid="merge-assign">
                <div className="t-micro mb-1.5 text-ink3">{t('team.assign')}</div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" data-testid="merge-assign-none" onClick={() => setMergeWorkerId('')} className={cls('tap inline-flex min-h-[44px] items-center rounded-full border px-3 text-[12px] font-bold', !mergeWorkerId ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')}>
                    {t('team.assign_unassigned')}
                  </button>
                  {workers.map((w) => (
                    <WorkerPickChip key={w.id} name={w.name} seed={w.id} selected={mergeWorkerId === w.id} onClick={() => setMergeWorkerId(w.id)} testid={`merge-assign-${w.id}`} />
                  ))}
                </div>
              </div>
            )}
            <textarea
              className="field mt-2 min-h-[104px] text-[16px] leading-relaxed"
              data-testid="merge-textarea"
              placeholder={t('merge.placeholder_default')}
              value={mergeText}
              onChange={(e) => setMergeText(e.target.value)}
              spellCheck={false}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {session?.demo ? (
                <button type="button" className="btn-ghost min-h-[44px] text-[12px]" data-testid="merge-sample" onClick={() => setMergeText(MERGE_SAMPLE)}>
                  <FileText size={12} /> {t('merge.sample')}
                </button>
              ) : null}
              <button
                type="button"
                className="btn-primary ml-auto !min-h-[44px] !w-auto whitespace-nowrap !px-4 !text-[13px]"
                data-testid="merge-submit"
                disabled={merging || !mergeText.trim()}
                onClick={submitMerge}
              >
                <Merge size={14} /> {merging ? t('merge.pending') : t('merge.submit')}
              </button>
            </div>
            {mergeResult && (
              <div className="mt-2.5 animate-riseIn" data-testid="merge-result">
                {mergeResult.added_count > 0 ? (
                  <div className="flex items-center gap-2 rounded-[13px] border border-accent/30 bg-card px-3 py-2 text-[13px] font-bold text-accent">
                    <CheckCircle2 size={14} /> {t('merge.added', { n: mergeResult.added_count })}
                  </div>
                ) : (
                  <div className="rounded-[13px] border border-hairline bg-card px-3 py-2 text-[13px] font-semibold text-warn">{t('merge.none')}</div>
                )}
                {mergeResult.unresolved.length > 0 && (
                  <div className="mt-2 rounded-[13px] border border-warn/25 bg-warn/5 px-3 py-2 text-[12px] text-warn">
                    <div className="font-bold">{t('merge.unresolved')}</div>
                    {mergeResult.unresolved.map((u, i) => <div key={i}>• {u}</div>)}
                  </div>
                )}
              </div>
            )}
          </div>

          <button className="btn-quiet mt-3 w-full !min-h-[44px] text-[13px]" onClick={onDispatched}>
            <Layers size={14} /> {t('nav.live')} <ChevronRight size={14} />
          </button>
        </div>
      )}

      <ParsePanel onSaved={() => onDispatched?.()} />
    </div>
  );
}
