import React, { useMemo, useState } from 'react';
import { Car, MapPin, Pencil, Plus, Search, TriangleAlert } from 'lucide-react';
import { useApp } from '../../lib/store';
import { CarEditor } from '../../components/CarEditor';
import { JobEditor } from '../../components/JobEditor';
import { AddCarsSheet } from '../../components/AddCarsSheet';
import { Empty, Sheet } from '../../components/ui';
import type { Job, Vehicle } from '../../shared/types';
import { TAG_DEFS } from '../../shared/glossary';
import { cls, fmtDateLocale } from '../../lib/utils';

export function CarsTab() {
  const { t, lang, vehicles, jobs, addVehicleNote, showToast } = useApp();
  const [q, setQ] = useState('');
  const [editor, setEditor] = useState<{ open: boolean; vehicle: Partial<Vehicle> | null }>({ open: false, vehicle: null });
  const [editJob, setEditJob] = useState<Job | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [noteFor, setNoteFor] = useState<Vehicle | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteKind, setNoteKind] = useState<'note' | 'scratch'>('note');

  const query = q.trim().toLowerCase();
  const filtered = useMemo(() => {
    const list = [...vehicles].sort((a, b) => (b.last_washed_at || b.updated_at || 0) - (a.last_washed_at || a.updated_at || 0));
    if (!query) return list;
    return list.filter((v) =>
      [v.plate_display, v.plate_key, v.model, v.color, v.notes, ...(v.scratch_notes || [])].join(' ').toLowerCase().includes(query),
    );
  }, [vehicles, query]);

  const missingFromShift = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const j of jobs) {
      const key = j.plate_key || (j.plate || '').replace(/[^0-9]/g, '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      if (!vehicles.some((v) => v.plate_key === key)) out.push(j.plate || key);
    }
    return out;
  }, [jobs, vehicles]);

  const saveNote = async () => {
    if (!noteFor || !noteText.trim()) return;
    await addVehicleNote(noteFor.id, noteText.trim(), noteKind);
    setNoteFor(null); setNoteText('');
    showToast(t('cars.saved'));
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-3">
      {/* v3.0.14 — today's shift cars: full edit (floor, bay, plate, tags, note, status) and delete */}
      <div className="mb-5" data-testid="cars-today-shift">
        <div className="mb-2 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold tracking-[-0.03em]">{t('cars.today_title')}</h2>
            <p className="t-caption text-ink2">{t('cars.today_sub')} · {jobs.length}</p>
          </div>
          <button className="btn-primary shrink-0 whitespace-nowrap !min-h-[44px] !w-auto !px-3.5 !text-[12.5px]" data-testid="cars-add-today" onClick={() => setAddOpen(true)}>
            <Plus size={14} /> {t('today.add_cars')}
          </button>
        </div>
        {jobs.length === 0 ? (
          <div className="card p-3.5 text-[12.5px] text-ink2">{t('today.no_shift_title')}</div>
        ) : (
          <div className="card divide-y divide-hairline p-1">
            {[...jobs].sort((a, b) => a.route_order - b.route_order).map((j) => (
              <button
                key={j.id}
                type="button"
                data-testid={`cars-job-${j.id}`}
                onClick={() => setEditJob(j)}
                className="tap flex w-full items-center gap-2.5 rounded-[12px] px-2.5 py-2 text-left"
                style={{ minHeight: 48 }}
              >
                <span className={cls('h-2.5 w-2.5 shrink-0 rounded-full', j.status === 'done' ? 'bg-good' : j.status === 'issue' ? 'bg-bad' : j.status === 'cant_find' ? 'bg-warn' : j.status === 'in_progress' ? 'bg-accent' : 'bg-ink3')} />
                <span className="num w-14 shrink-0 text-[13px] font-bold text-route">{j.floor_code} · {j.pillar_code}</span>
                <span className="num flex-1 truncate text-[17px] font-bold">{j.plate || '—'}</span>
                <span className="hidden gap-1 sm:flex">
                  {j.tags.slice(0, 3).map((tg) => (
                    <span key={tg} className="chip chip-grey !px-2 !py-0.5 !text-[10px]">{TAG_DEFS[tg]?.ko || tg}</span>
                  ))}
                </span>
                <span className="t-caption shrink-0 text-ink3">{t(`job.st_${j.status}` as any)}</span>
                <Pencil size={13} className="shrink-0 text-ink3" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mb-3 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-[-0.03em]">{t('cars.title')}</h1>
          <p className="t-caption text-ink2">{t('cars.sub')}</p>
        </div>
        <button className="btn-primary shrink-0 whitespace-nowrap !min-h-[44px] !w-auto !px-3.5 !text-[12.5px]" data-testid="cars-add" onClick={() => setEditor({ open: true, vehicle: null })}>
          <Plus size={14} /> {t('cars.add')}
        </button>
      </div>

      <div className="relative mb-3">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink3" />
        <input className="field num pl-10 font-semibold" aria-label={t('cars.search_ph')} data-testid="cars-search" placeholder={t('cars.search_ph')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {missingFromShift.length > 0 && !query && (
        <div className="card-inset mb-3 p-3">
          <div className="t-micro mb-2 text-ink3">{t('cars.back_to_job')}</div>
          <div className="flex flex-wrap gap-1.5">
            {missingFromShift.map((plate) => (
              <button key={plate} onClick={() => setEditor({ open: true, vehicle: { plate_display: plate } })} className="chip min-h-[44px] bg-accentSoft text-accent tap"><Plus size={12} /> {plate}</button>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        query ? <Empty icon={<Search size={24} />} title={t('cars.empty_search')} sub={q} /> : (
          <Empty icon={<Car size={24} />} title={t('cars.no_cars')} sub={t('cars.no_cars_sub')} action={<button className="btn-primary !w-auto" onClick={() => setEditor({ open: true, vehicle: null })}><Plus size={14} /> {t('cars.add')}</button>} />
        )
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {filtered.map((v) => (
            <div key={v.id} data-testid="car-card" className="card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="num truncate text-[24px] font-bold tracking-[-0.02em]">{v.plate_display}</div>
                  <div className="mt-0.5 truncate text-[13.5px] font-bold text-route">{[v.model, v.color].filter(Boolean).join(' · ') || '—'}</div>
                </div>
                <button className="btn-quiet !min-h-[44px] !px-3 text-[12px] shrink-0" onClick={() => setEditor({ open: true, vehicle: v })}><Pencil size={12} /> {t('common.edit')}</button>
              </div>
              {v.notes ? <div className="t-secondary mt-2 flex items-start gap-1.5 text-ink2"><MapPin size={12} className="mt-1 shrink-0" /> <span>{v.notes}</span></div> : null}
              {v.scratch_notes?.length ? (
                <div className="mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold text-bad"><TriangleAlert size={12} className="mt-0.5 shrink-0" /><span>{v.scratch_notes.slice(-2).join(' · ')}</span></div>
              ) : null}
              <div className="t-caption mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-ink3">
                <span>{t('cars.last_seen')}: {v.last_floor_code ? `${v.last_floor_code} ${v.last_pillar_code || ''}` : t('cars.never')}</span>
                <span>{t('cars.seen_times', { n: v.seen_count || 0 })}</span>
                <span>{t('cars.last_washed')}: {v.last_washed_at ? fmtDateLocale(v.last_washed_at, lang) : t('cars.never')}</span>
              </div>
              <div className="mt-3 flex gap-2">
                <button className="btn-quiet !min-h-[44px] flex-1 text-[12px]" data-testid="car-add-note" onClick={() => { setNoteFor(v); setNoteText(''); setNoteKind('note'); }}>
                  <Pencil size={12} /> {t('cars.add_note')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="t-caption mt-4 px-1 text-ink3">{t('cars.sync_note')}</p>
      <CarEditor open={editor.open} onClose={() => setEditor({ open: false, vehicle: null })} vehicle={editor.vehicle} />
      <JobEditor open={!!editJob} onClose={() => setEditJob(null)} job={editJob} />
      <AddCarsSheet open={addOpen} onClose={() => setAddOpen(false)} />

      <Sheet open={!!noteFor} onClose={() => setNoteFor(null)} title={`${noteFor?.plate_display || ''} · ${t('cars.add_note')}`}>
        <div className="mb-3 flex gap-2">
          {(['note', 'scratch'] as const).map((k) => (
            <button key={k} onClick={() => setNoteKind(k)} className={cls('tap min-h-[46px] flex-1 rounded-btn border text-[13px] font-bold', noteKind === k ? (k === 'scratch' ? 'border-bad bg-badSoft text-bad' : 'border-accent bg-accentSoft text-accent') : 'border-hairline bg-card text-ink2')}>
              {k === 'scratch' ? <span className="inline-flex items-center gap-1"><TriangleAlert size={12} /> {t('cars.scratch_notes')}</span> : <span className="inline-flex items-center gap-1"><Pencil size={12} /> {t('cars.notes')}</span>}
            </button>
          ))}
        </div>
        <input className="field mb-3" aria-label={t('cars.note_ph')} placeholder={t('cars.note_ph')} value={noteText} onChange={(e) => setNoteText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void saveNote(); }} />
        <button className="btn-primary" data-testid="car-note-save" onClick={saveNote} disabled={!noteText.trim()}>{t('common.save')}</button>
      </Sheet>
    </div>
  );
}
