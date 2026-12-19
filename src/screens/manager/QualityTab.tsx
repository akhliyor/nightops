import React, { useMemo, useState } from 'react';
import { useApp } from '../../lib/store';
import { Empty, TagPill } from '../../components/ui';
import { RESIDENT_NOTICES, noticeDateNow } from '../../shared/content';
import type { Job } from '../../shared/types';
import { cls, copyText } from '../../lib/utils';

type PhotoFilter = 'all' | 'before' | 'after' | 'scratch' | 'issue';

export function QualityTab() {
  const { t, lang, session, building, jobs, photos, pendingPhotos, showToast } = useApp();
  const [filter, setFilter] = useState<PhotoFilter>('all');
  const [noticeJobId, setNoticeJobId] = useState<string>('');

  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);

  const pendingUrls = useMemo(() => {
    return pendingPhotos.map((p) => ({
      key: p.client_uuid, kind: p.kind, job_id: p.job_id, taken_at: p.taken_at, pending: true,
      url: URL.createObjectURL(p.blob),
    }));
  }, [pendingPhotos]);

  const allPhotos = useMemo(() => {
    const uploaded = photos.map((p) => ({
      key: p.id, kind: p.kind, job_id: p.job_id, taken_at: p.taken_at, pending: false,
      url: session ? `/api/photos/${p.id}/file?token=${encodeURIComponent(session.token)}` : '',
    }));
    return [...pendingUrls, ...uploaded];
  }, [photos, pendingUrls, session]);

  const filteredPhotos = filter === 'all' ? allPhotos : allPhotos.filter((p) => p.kind === filter);

  const scratchCases = useMemo(() => {
    return jobs.filter((j) => j.tags.includes('scratch_caution') || j.status === 'issue' || j.status === 'cant_find');
  }, [jobs]);

  const noticeJob: Job | null = jobs.find((j) => j.id === noticeJobId) || null;
  const noticeVars = {
    plate: noticeJob?.plate || '—',
    floor: noticeJob?.floor_code || '—',
    pillar: noticeJob?.pillar_code || '—',
    building: building?.name_ko || building?.name || '',
    date: noticeDateNow(),
  };

  const filters: Array<{ key: PhotoFilter; label: string }> = [
    { key: 'all', label: t('q.all') },
    { key: 'before', label: t('q.before') },
    { key: 'after', label: t('q.after') },
    { key: 'scratch', label: t('q.scratch') },
    { key: 'issue', label: t('q.issue') },
  ];

  return (
    <div className="px-4 pt-2 pb-6 max-w-4xl mx-auto">
      <h1 className="text-xl font-extrabold tracking-tight">{t('q.title')}</h1>
      <p className="text-[11px] text-muted mb-4">{t('q.sub')}</p>

      <section className="mb-5">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="label">{t('q.proofs')} · {allPhotos.length}</h2>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {filters.map((f) => (
              <button
                key={f.key}
                data-testid={`q-filter-${f.key}`}
                onClick={() => setFilter(f.key)}
                className={cls('shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold border', filter === f.key ? 'bg-cyan/15 border-cyan/60 text-cyan' : 'bg-surface2 border-line text-muted')}
              >{f.label}</button>
            ))}
          </div>
        </div>
        {filteredPhotos.length === 0 ? (
          <Empty icon="📷" title={t('q.no_photos')} sub={t('q.no_photos_sub')} />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {filteredPhotos.map((p) => {
              const j = jobById.get(p.job_id);
              return (
                <div key={p.key} className="card-flat overflow-hidden" data-testid="proof-card">
                  <div className="aspect-square bg-black/40 relative">
                    {p.url ? <img src={p.url} alt={p.kind} className="w-full h-full object-cover" loading="lazy" /> : null}
                    <span className="absolute top-2 left-2 chip bg-obsidian/80 text-ink border border-white/15">{p.kind}</span>
                    {p.pending ? <span className="absolute top-2 right-2 chip bg-amber/20 text-amber border border-amber/40">{t('q.photo_local')}</span> : null}
                  </div>
                  <div className="p-2.5">
                    <div className="text-sm font-extrabold text-cyan">{j ? `${j.floor_code} · ${j.pillar_code}` : '—'}</div>
                    <div className="text-lg font-black tabular">{j?.plate || t('q.no_plate')}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="mb-5">
        <h2 className="label mb-2">{t('q.scratch_cases')} · {scratchCases.length}</h2>
        {scratchCases.length === 0 ? (
          <div className="card p-4 text-sm text-muted">{t('q.no_scratches')}</div>
        ) : (
          <div className="space-y-2">
            {scratchCases.map((j) => (
              <div key={j.id} className="card p-4" data-testid="scratch-case">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-extrabold text-cyan">{j.floor_code} · {j.pillar_code}</span>
                  <span className="text-xl font-black tabular">{j.plate || '—'}</span>
                  <span className={cls('chip border ml-auto', j.status === 'issue' ? 'bg-danger/15 text-danger border-danger/40' : j.status === 'cant_find' ? 'bg-amber/15 text-amber border-amber/40' : 'bg-white/5 text-muted border-line')}>
                    {j.status === 'issue' ? t('q.issue') : j.status === 'cant_find' ? t('live.not_found_alert') : t('q.scratch')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">{j.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}</div>
                {j.note_original && <div className="text-xs text-muted mt-2">✎ {j.note_original}</div>}
                {j.manager_reply && <div className="text-xs text-cyan mt-1.5">↩ {j.manager_reply}</div>}
                <div className="text-[11px] text-muted mt-2">{t('q.photo_count', { n: j.photo_count || 0 })}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="label mb-1">{t('q.notices')}</h2>
        <p className="text-[11px] text-muted mb-3">{t('q.notice_sub')}</p>
        <div className="card p-4 mb-3">
          <label className="label block mb-1.5">{t('q.fill_job')}</label>
          <select className="input" data-testid="q-notice-job" value={noticeJobId} onChange={(e) => setNoticeJobId(e.target.value)}>
            <option value="">{t('q.none_selected')}</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>{j.floor_code} · {j.pillar_code} · {j.plate || t('q.no_plate')}</option>
            ))}
          </select>
        </div>
        <div className="space-y-3">
          {RESIDENT_NOTICES.map((tpl) => {
            const text = tpl.build(noticeVars);
            return (
              <div key={tpl.key} className="card p-4" data-testid={`notice-${tpl.key}`}>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="font-extrabold">{t(tpl.titleKey as any)}</h3>
                  <button className="btn-cyan !min-h-[40px] !px-3 text-xs shrink-0" onClick={async () => { await copyText(text); showToast(t('q.copied')); }}>
                    📋 {t('q.copy_notice')}
                  </button>
                </div>
                <pre className="text-xs text-ink/85 whitespace-pre-wrap font-sans leading-relaxed bg-black/25 rounded-2xl p-3">{text}</pre>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
