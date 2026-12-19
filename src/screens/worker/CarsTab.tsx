import React, { useMemo, useState } from 'react';
import { useApp } from '../../lib/store';
import { CarEditor } from '../../components/CarEditor';
import { Empty, Sheet } from '../../components/ui';
import type { Vehicle } from '../../shared/types';
import { cls, fmtClock, fmtDateLocale } from '../../lib/utils';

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

  // plates in tonight's shift not yet in Car Memory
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
    setNoteFor(null);
    setNoteText('');
    showToast(t('cars.saved'));
  };

  return (
    <div className="px-4 pt-2 pb-6 max-w-3xl mx-auto">
      <div className="flex items-end justify-between gap-2 mb-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">{t('cars.title')}</h1>
          <p className="text-[11px] text-muted">{t('cars.sub')}</p>
        </div>
        <button className="btn-primary !min-h-[44px] !px-4 text-sm shrink-0" data-testid="cars-add" onClick={() => setEditor({ open: true, vehicle: null })}>＋ {t('cars.add')}</button>
      </div>

      <div className="relative mb-3">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted">🔍</span>
        <input
          className="input pl-10"
          data-testid="cars-search"
          placeholder={t('cars.search_ph')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {missingFromShift.length > 0 && !query && (
        <div className="card-flat p-3 mb-3">
          <div className="label mb-2">{t('cars.back_to_job')}</div>
          <div className="flex flex-wrap gap-1.5">
            {missingFromShift.map((plate) => (
              <button
                key={plate}
                onClick={() => setEditor({ open: true, vehicle: { plate_display: plate } })}
                className="rounded-full px-3 py-1.5 text-xs font-bold border border-cyan/40 bg-cyan/10 text-cyan"
              >＋ {plate}</button>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        query ? (
          <Empty icon="🔍" title={t('cars.empty_search')} sub={q} />
        ) : (
          <Empty
            icon="🚗"
            title={t('cars.no_cars')}
            sub={t('cars.no_cars_sub')}
            action={<button className="btn-primary" onClick={() => setEditor({ open: true, vehicle: null })}>＋ {t('cars.add')}</button>}
          />
        )
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {filtered.map((v) => (
            <div key={v.id} data-testid="car-card" className="card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-2xl font-black tracking-tight tabular truncate">{v.plate_display}</div>
                  <div className="text-sm font-bold text-cyan mt-0.5 truncate">{[v.model, v.color].filter(Boolean).join(' · ') || '—'}</div>
                </div>
                <button className="btn-ghost !min-h-[40px] !px-3 text-xs shrink-0" onClick={() => setEditor({ open: true, vehicle: v })}>✎ {t('common.edit')}</button>
              </div>
              {v.notes ? <div className="text-xs text-ink/85 mt-2 leading-relaxed">📍 {v.notes}</div> : null}
              {v.scratch_notes?.length ? (
                <div className="text-xs text-danger/90 mt-1.5 leading-relaxed">⚠ {v.scratch_notes.slice(-2).join(' · ')}</div>
              ) : null}
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted mt-2.5">
                <span>{t('cars.last_seen')}: {v.last_floor_code ? `${v.last_floor_code} ${v.last_pillar_code || ''}` : t('cars.never')}</span>
                <span>{t('cars.seen_times', { n: v.seen_count || 0 })}</span>
                <span>{t('cars.last_washed')}: {v.last_washed_at ? fmtDateLocale(v.last_washed_at, lang) : t('cars.never')}</span>
              </div>
              <div className="flex gap-2 mt-3">
                <button
                  className="btn-soft !min-h-[40px] text-xs flex-1"
                  data-testid="car-add-note"
                  onClick={() => { setNoteFor(v); setNoteText(''); setNoteKind('note'); }}
                >✎ {t('cars.add_note')}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="text-[11px] text-muted mt-4 px-1">{t('cars.sync_note')}</p>

      <CarEditor open={editor.open} onClose={() => setEditor({ open: false, vehicle: null })} vehicle={editor.vehicle} />

      <Sheet open={!!noteFor} onClose={() => setNoteFor(null)} title={`${noteFor?.plate_display || ''} · ${t('cars.add_note')}`}>
        <div className="flex gap-2 mb-3">
          {(['note', 'scratch'] as const).map((k) => (
            <button
              key={k}
              onClick={() => setNoteKind(k)}
              className={cls('btn flex-1 border', noteKind === k ? (k === 'scratch' ? 'bg-danger/15 border-danger/60 text-danger' : 'bg-cyan/15 border-cyan/60 text-cyan') : 'bg-surface2 border-line text-ink')}
            >
              {k === 'scratch' ? `⚠ ${t('cars.scratch_notes')}` : `✎ ${t('cars.notes')}`}
            </button>
          ))}
        </div>
        <input
          className="input mb-3"
          placeholder={t('cars.note_ph')}
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void saveNote(); }}
        />
        <button className="btn-primary w-full" data-testid="car-note-save" onClick={saveNote} disabled={!noteText.trim()}>{t('common.save')}</button>
      </Sheet>
    </div>
  );
}
