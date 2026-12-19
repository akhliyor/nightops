import React, { useMemo, useState } from 'react';
import { Camera, Check, Copy, Pencil, Reply } from 'lucide-react';
import { useApp } from '../../lib/store';
import { CrossfadeIcon, Empty, TagPill } from '../../components/ui';
import { RESIDENT_NOTICES, noticeDateNow } from '../../shared/content';
import type { Job } from '../../shared/types';
import { cls, copyText } from '../../lib/utils';

type PhotoFilter = 'all' | 'before' | 'after' | 'scratch' | 'issue';

export function QualityTab() {
  const { t, lang, session, building, jobs, photos, pendingPhotos, showToast } = useApp();
  const [filter, setFilter] = useState<PhotoFilter>('all');
  const [noticeJobId, setNoticeJobId] = useState<string>('');
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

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
  // With no car picked yet the notice stays a clean fill-in template (Korean brackets)
  // instead of a row of broken-looking em dashes.
  const noticeVars = {
    plate: noticeJob?.plate || '[차량번호]',
    floor: noticeJob?.floor_code || '[층]',
    pillar: noticeJob?.pillar_code || '[기둥]',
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
      <h1 className="text-xl font-bold tracking-tight">{t('q.title')}</h1>
      <p className="text-[11px] text-ink2 mb-4">{t('q.sub')}</p>

      <section className="mb-5">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h2 className="label">{t('q.proofs')} · {allPhotos.length}</h2>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {filters.map((f) => (
              <button
                key={f.key}
                data-testid={`q-filter-${f.key}`}
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={cls('min-h-[44px] shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold', filter === f.key ? 'border-route/60 bg-routeSoft text-route' : 'border-hairline bg-inset text-ink2')}
              >{f.label}</button>
            ))}
          </div>
        </div>
        {filteredPhotos.length === 0 ? (
          <Empty icon={<Camera size={24} />} title={t('q.no_photos')} sub={t('q.no_photos_sub')} />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {filteredPhotos.map((p) => {
              const j = jobById.get(p.job_id);
              return (
                <div key={p.key} className="card-inset overflow-hidden" data-testid="proof-card">
                  <div className="aspect-square bg-inset relative">
                    {p.url ? <img src={p.url} alt={p.kind} width={320} height={320} className="h-full w-full object-cover" loading="lazy" decoding="async" /> : null}
                    <span className="absolute top-2 left-2 chip bg-obsidian/80 text-ink border border-hairline">{p.kind}</span>
                    {p.pending ? <span className="absolute top-2 right-2 chip chip-warn">{t('q.photo_local')}</span> : null}
                  </div>
                  <div className="p-2.5">
                    <div className="text-sm font-bold text-route">{j ? `${j.floor_code} · ${j.pillar_code}` : '—'}</div>
                    <div className="text-lg font-bold tabular">{j?.plate || t('q.no_plate')}</div>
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
          <div className="card p-4 sm:p-5 text-sm text-ink2">{t('q.no_scratches')}</div>
        ) : (
          <div className="space-y-2">
            {scratchCases.map((j) => (
              <div key={j.id} className="card p-4 sm:p-5" data-testid="scratch-case">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-route">{j.floor_code} · {j.pillar_code}</span>
                  <span className="text-xl font-bold tabular">{j.plate || '—'}</span>
                  <span className={cls('chip ml-auto', j.status === 'issue' ? 'chip-bad' : j.status === 'cant_find' ? 'chip-warn' : 'bg-inset text-ink2 border border-hairline')}>
                    {j.status === 'issue' ? t('q.issue') : j.status === 'cant_find' ? t('live.not_found_alert') : t('q.scratch')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2">{j.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}</div>
                {j.note_original && <div className="mt-2 flex items-start gap-1.5 text-xs text-ink2"><Pencil size={12} className="mt-0.5 shrink-0" /> <span>{j.note_original}</span></div>}
                {j.manager_reply && <div className="mt-1.5 flex items-start gap-1.5 text-xs text-route"><Reply size={12} className="mt-0.5 shrink-0" /> <span>{j.manager_reply}</span></div>}
                <div className="text-[11px] text-ink2 mt-2">{t('q.photo_count', { n: j.photo_count || 0 })}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="label mb-1">{t('q.notices')}</h2>
        <p className="text-[11px] text-ink2 mb-3">{t('q.notice_sub')}</p>
        <div className="card p-4 sm:p-5 mb-5">
          <label className="label block mb-1.5" htmlFor="q-notice-job">{t('q.fill_job')}</label>
          <select id="q-notice-job" className="field" aria-label={t('q.fill_job')} data-testid="q-notice-job" value={noticeJobId} onChange={(e) => setNoticeJobId(e.target.value)}>
            <option value="">{t('q.none_selected')}</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>{j.floor_code} · {j.pillar_code} · {j.plate || t('q.no_plate')}</option>
            ))}
          </select>
        </div>
        <div className="space-y-5">
          {RESIDENT_NOTICES.map((tpl) => {
            const text = tpl.build(noticeVars);
            return (
              <div key={tpl.key} className="card min-w-0 p-4 sm:p-5" data-testid={`notice-${tpl.key}`}>
                <div className="mb-3 flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <h3 className="min-w-0 text-[15px] font-bold leading-snug tracking-[-0.01em]">{t(tpl.titleKey as any)}</h3>
                  <button
                    className="btn-primary whitespace-nowrap !min-h-[44px] !w-auto shrink-0 self-start !px-3.5 text-xs sm:self-auto"
                    data-testid={`notice-copy-${tpl.key}`}
                    data-allow-wrap="true"
                    onClick={async () => { await copyText(text); showToast(t('q.copied')); setCopiedNotice(tpl.key); setTimeout(() => setCopiedNotice((c) => (c === tpl.key ? null : c)), 1500); }}
                  >
                    <CrossfadeIcon on={copiedNotice === tpl.key} from={<Copy size={14} />} to={<Check size={14} />} /> {t('q.copy_notice')}
                  </button>
                </div>
                <pre className="min-w-0 whitespace-pre-wrap break-words rounded-[14px] bg-inset p-3 font-sans text-xs leading-relaxed text-ink/85">{text}</pre>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
