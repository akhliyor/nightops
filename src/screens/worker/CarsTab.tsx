import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Search, TriangleAlert } from 'lucide-react';
import { useApp } from '../../lib/store';
import { CarEditor } from '../../components/CarEditor';
import { Empty, Sheet } from '../../components/ui';
import type { Vehicle } from '../../shared/types';
import { cls, fmtDateLocale } from '../../lib/utils';

export function CarsTab() {
  const { t, lang, vehicles, jobs, addVehicleNote, showToast } = useApp();
  const [q, setQ] = useState('');
  const [editor, setEditor] = useState<{ open: boolean; vehicle: Partial<Vehicle> | null }>({ open: false, vehicle: null });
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
      <div className="mb-3 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[22px] font-extrabold tracking-[-0.03em]">{t('cars.title')}</h1>
          <p className="t-caption text-ink2">{t('cars.sub')}</p>
        </div>
        <button className="btn-primary shrink-0 whitespace-nowrap !min-h-[42px] !w-auto !px-3.5 !text-[12.5px]" data-testid="cars-add" onClick={() => setEditor({ open: true, vehicle: null })}>
          <Plus size={15} /> {t('cars.add')}
        </button>
      </div>

      <div className="relative mb-3">
        <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink3" />
        <input className="field num pl-10 font-semibold" data-testid="cars-search" placeholder={t('cars.search_ph')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {missingFromShift.length > 0 && !query && (
        <div className="card-inset mb-3 p-3">
          <div className="t-micro mb-2 text-ink3">{t('cars.back_to_job')}</div>
          <div className="flex flex-wrap gap-1.5">
            {missingFromShift.map((plate) => (
              <button key={plate} onClick={() => setEditor({ open: true, vehicle: { plate_display: plate } })} className="chip bg-accentSoft text-accent tap">＋ {plate}</button>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        query ? <Empty icon={<Search size={24} />} title={t('cars.empty_search')} sub={q} /> : (
          <Empty icon="🚗" title={t('cars.no_cars')} sub={t('cars.no_cars_sub')} action={<button className="btn-primary !w-auto" onClick={() => setEditor({ open: true, vehicle: null })}><Plus size={15} /> {t('cars.add')}</button>} />
        )
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {filtered.map((v) => (
            <div key={v.id} data-testid="car-card" className="card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="num truncate text-[24px] font-black tracking-[-0.02em]">{v.plate_display}</div>
                  <div className="mt-0.5 truncate text-[13.5px] font-bold text-route">{[v.model, v.color].filter(Boolean).join(' · ') || '—'}</div>
                </div>
                <button className="btn-quiet !min-h-[36px] !px-3 text-[12px] shrink-0" onClick={() => setEditor({ open: true, vehicle: v })}><Pencil size={13} /> {t('common.edit')}</button>
              </div>
              {v.notes ? <div className="t-secondary mt-2 text-ink2">📍 {v.notes}</div> : null}
              {v.scratch_notes?.length ? (
                <div className="mt-1.5 flex items-start gap-1.5 text-[12px] font-semibold text-bad"><TriangleAlert size={13} className="mt-0.5 shrink-0" /><span>{v.scratch_notes.slice(-2).join(' · ')}</span></div>
              ) : null}
              <div className="t-caption mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-ink3">
                <span>{t('cars.last_seen')}: {v.last_floor_code ? `${v.last_floor_code} ${v.last_pillar_code || ''}` : t('cars.never')}</span>
                <span>{t('cars.seen_times', { n: v.seen_count || 0 })}</span>
                <span>{t('cars.last_washed')}: {v.last_washed_at ? fmtDateLocale(v.last_washed_at, lang) : t('cars.never')}</span>
              </div>
              <div className="mt-3 flex gap-2">
                <button className="btn-quiet !min-h-[38px] flex-1 text-[12px]" data-testid="car-add-note" onClick={() => { setNoteFor(v); setNoteText(''); setNoteKind('note'); }}>
                  <Pencil size={13} /> {t('cars.add_note')}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="t-caption mt-4 px-1 text-ink3">{t('cars.sync_note')}</p>
      <CarEditor open={editor.open} onClose={() => setEditor({ open: false, vehicle: null })} vehicle={editor.vehicle} />

      <Sheet open={!!noteFor} onClose={() => setNoteFor(null)} title={`${noteFor?.plate_display || ''} · ${t('cars.add_note')}`}>
        <div className="mb-3 flex gap-2">
          {(['note', 'scratch'] as const).map((k) => (
            <button key={k} onClick={() => setNoteKind(k)} className={cls('tap min-h-[46px] flex-1 rounded-btn border text-[13px] font-bold', noteKind === k ? (k === 'scratch' ? 'border-bad bg-badSoft text-bad' : 'border-accent bg-accentSoft text-accent') : 'border-hairline bg-card text-ink2')}>
              {k === 'scratch' ? `⚠ ${t('cars.scratch_notes')}` : `✎ ${t('cars.notes')}`}
            </button>
          ))}
        </div>
        <input className="field mb-3" placeholder={t('cars.note_ph')} value={noteText} onChange={(e) => setNoteText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void saveNote(); }} />
        <button className="btn-primary" data-testid="car-note-save" onClick={saveNote} disabled={!noteText.trim()}>{t('common.save')}</button>
      </Sheet>
    </div>
  );
}
