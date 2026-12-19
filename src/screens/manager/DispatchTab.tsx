import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, ChevronRight, Layers, Merge, Sparkles } from 'lucide-react';
import { useApp } from '../../lib/store';
import { ParsePanel } from '../../components/ParsePanel';
import { TagPill } from '../../components/ui';
import { cls, fmtDateLocale } from '../../lib/utils';

const MERGE_SAMPLE = `5층 -> 이거하고 1층 go
5층 D12 9090 기스주의
1층 C07 5512 Wax 세차`;

export function DispatchTab({ onDispatched }: { onDispatched?: () => void }) {
  const { t, lang, shift, jobs, building, mergeDispatch, showToast } = useApp();
  const [mergeText, setMergeText] = useState('');
  const [merging, setMerging] = useState(false);
  const [mergeResult, setMergeResult] = useState<{ added_count: number; unresolved: string[] } | null>(null);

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
      const res = await mergeDispatch(shift.id, mergeText.trim());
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
        <h1 className="text-[22px] font-extrabold tracking-[-0.03em]">{t('disp.title')}</h1>
        <p className="t-caption leading-relaxed text-ink2">{t('disp.sub')}</p>
      </div>

      {shift && jobs.length > 0 && (
        <div className="card mb-4 border-accent/30 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="t-micro text-ink3">{t('disp.today_shift')}</div>
              <div className="t-headline mt-0.5 truncate">{fmtDateLocale(shift.starts_at, lang)} · {building?.name_ko || building?.name}</div>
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
              <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-route text-white"><Merge size={15} /></span>
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-extrabold">{t('merge.title')}</div>
                <div className="t-caption text-ink2">{t('merge.keep_note')}</div>
              </div>
            </div>
            <p className="t-caption mt-2 leading-relaxed text-ink2">{t('merge.sub')}</p>
            <textarea
              className="field mt-2 min-h-[104px] font-mono text-[13px] leading-relaxed"
              data-testid="merge-textarea"
              placeholder={t('merge.placeholder_default')}
              value={mergeText}
              onChange={(e) => setMergeText(e.target.value)}
              spellCheck={false}
            />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className="btn-ghost text-[12px]" data-testid="merge-sample" onClick={() => setMergeText(MERGE_SAMPLE)}>
                <Sparkles size={13} /> {t('merge.sample')}
              </button>
              <button
                type="button"
                className="btn-primary ml-auto !min-h-[44px] !w-auto !px-5 !text-[13.5px]"
                data-testid="merge-submit"
                disabled={merging || !mergeText.trim()}
                onClick={submitMerge}
              >
                <Merge size={15} /> {merging ? t('merge.pending') : t('merge.submit')}
              </button>
            </div>
            {mergeResult && (
              <div className="mt-2.5 animate-riseIn" data-testid="merge-result">
                {mergeResult.added_count > 0 ? (
                  <div className="flex items-center gap-2 rounded-[13px] border border-accent/30 bg-card px-3 py-2 text-[13px] font-bold text-accent">
                    <CheckCircle2 size={15} /> {t('merge.added', { n: mergeResult.added_count })}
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
