import React, { useMemo } from 'react';
import { useApp } from '../../lib/store';
import { ParsePanel } from '../../components/ParsePanel';
import { fmtDateLocale } from '../../lib/utils';
import { TagPill } from '../../components/ui';

export function DispatchTab({ onDispatched }: { onDispatched?: () => void }) {
  const { t, lang, shift, jobs, building } = useApp();

  const summary = useMemo(() => {
    const done = jobs.filter((j) => j.status === 'done').length;
    const tags = new Set<string>();
    jobs.forEach((j) => j.tags.forEach((x) => tags.add(x)));
    const floors = [...new Set(jobs.map((j) => j.floor_code))].sort();
    return { total: jobs.length, done, tags: [...tags].slice(0, 6), floors };
  }, [jobs]);

  return (
    <div className="px-4 pt-2 pb-6 max-w-3xl mx-auto">
      <div className="mb-3">
        <h1 className="text-xl font-extrabold tracking-tight">{t('disp.title')}</h1>
        <p className="text-[11px] text-muted leading-relaxed">{t('disp.sub')}</p>
      </div>

      {shift && jobs.length > 0 && (
        <div className="card-flat p-3.5 mb-3 border-emerald/30 bg-emerald/5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="label">{t('disp.today_shift')}</div>
              <div className="text-sm font-bold">{fmtDateLocale(shift.starts_at, lang)} · {building?.name_ko || building?.name}</div>
            </div>
            <span className={`chip border ${shift.status === 'closed' ? 'bg-white/5 text-muted border-line' : 'bg-emerald/15 text-emerald border-emerald/40'}`}>{shift.status}</span>
          </div>
          <div className="flex flex-wrap gap-2 mt-2.5 items-center">
            <span className="chip bg-cyan/15 text-cyan border border-cyan/40">{t('disp.summary_cars', { n: summary.total })}</span>
            <span className="chip bg-emerald/15 text-emerald border border-emerald/40">{t('live.done')} {summary.done}</span>
            <span className="text-[11px] text-muted">{summary.floors.join(' · ')}</span>
          </div>
          {summary.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {summary.tags.map((tg) => <TagPill key={tg} tag={tg as any} lang={lang} />)}
            </div>
          )}
          <button className="btn-ghost w-full mt-3 !min-h-[44px] text-sm" onClick={onDispatched}>{t('nav.live')} →</button>
        </div>
      )}

      <ParsePanel onSaved={() => onDispatched?.()} />
    </div>
  );
}
