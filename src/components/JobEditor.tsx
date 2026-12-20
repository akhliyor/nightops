import React, { useEffect, useState } from 'react';
import { Check, Pencil, Trash2 } from 'lucide-react';
import { useApp } from '../lib/store';
import type { Job, TagKey } from '../shared/types';
import { Sheet } from './ui';
import { cls } from '../lib/utils';
import { TAG_DEFS, matchTags } from '../shared/glossary';

const ALL_TAGS = (Object.keys(TAG_DEFS) as TagKey[]).filter((k) => k !== 'cannot_locate');
const STATUSES: Job['status'][] = ['queued', 'in_progress', 'done', 'skipped', 'issue', 'cant_find'];
const NOTE_CHIPS = ['기스주의', 'Wax 세차', '전체유리', '하단 신경', '휠 집중', '스티커', '세차 신경', '!!!!!!!!'];

/** v3.0.14 — full editor for one car of today's shift: floor, bay/pillar, plate, model, tags, note, status, delete. */
export function JobEditor({ open, onClose, job }: { open: boolean; onClose: () => void; job: Job | null }) {
  const { t, lang, building, updateJob, deleteJob, showToast } = useApp();
  const [floor, setFloor] = useState('B5');
  const [pillar, setPillar] = useState('');
  const [plate, setPlate] = useState('');
  const [model, setModel] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<Job['status']>('queued');
  const [tags, setTags] = useState<TagKey[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const floors = building?.floors?.map((f) => f.code) ?? ['B1', 'B2', 'B3', 'B4', 'B5'];

  useEffect(() => {
    if (!open || !job) return;
    setFloor(job.floor_code || floors[0]);
    setPillar(job.pillar_code || '');
    setPlate(job.plate || '');
    setModel(job.model_text || '');
    setNote(job.note_original || '');
    setStatus(job.status || 'queued');
    setTags([...(job.tags || [])]);
    setErr(null);
    setConfirmDelete(false);
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, job?.id]);

  if (!job) return <Sheet open={false} onClose={onClose} title=""><span /></Sheet>;

  const toggleTag = (k: TagKey) => setTags((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));

  const addNoteChip = (label: string) => {
    setNote((prev) => {
      const next = prev.includes(label) ? prev : prev ? `${prev} · ${label}` : label;
      const auto = matchTags(next) as TagKey[];
      setTags((cur) => Array.from(new Set([...cur, ...auto])));
      return next;
    });
  };

  const save = async () => {
    const p = pillar.trim().toUpperCase();
    if (!/^[A-F]-?\d{1,2}$/.test(p)) { setErr(t('job.need_pillar')); return; }
    setBusy(true);
    try {
      await updateJob(job.id, {
        floor_code: floor,
        pillar_code: p,
        plate: plate.trim() || null,
        model_text: model.trim() || null,
        note_original: note.trim() || null,
        status,
        tags,
      });
      showToast(t('job.saved'));
      onClose();
    } catch (e: any) {
      setErr(e?.message || t('ai.error'));
    } finally { setBusy(false); }
  };

  const remove = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setBusy(true);
    try {
      await deleteJob(job.id);
      showToast(t('job.deleted'));
      onClose();
    } catch (e: any) {
      setErr(e?.message || t('ai.error'));
    } finally { setBusy(false); }
  };

  const statusLabel = (s: Job['status']) => t(`job.st_${s}` as any);

  return (
    <Sheet open={open} onClose={onClose} title={`${t('job.edit_title')} · ${job.floor_code} ${job.pillar_code}`}>
      <div className="space-y-4" data-testid="job-editor">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label block mb-1">{t('job.floor')}</label>
            <select className="field" data-testid="job-floor" aria-label={t('job.floor')} value={floor} onChange={(e) => setFloor(e.target.value)}>
              {floors.map((fc) => <option key={fc} value={fc}>{fc}</option>)}
            </select>
          </div>
          <div>
            <label className="label block mb-1">{t('job.pillar')}</label>
            <input
              className="field uppercase"
              data-testid="job-pillar"
              aria-label={t('job.pillar')}
              placeholder="B19"
              value={pillar}
              onChange={(e) => setPillar(e.target.value.toUpperCase())}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label block mb-1">{t('job.plate')}</label>
            <input
              className="field num font-bold"
              data-testid="job-plate"
              aria-label={t('job.plate')}
              inputMode="numeric"
              placeholder="4735"
              value={plate}
              onChange={(e) => setPlate(e.target.value)}
            />
          </div>
          <div>
            <label className="label block mb-1">{t('job.model')}</label>
            <input className="field" data-testid="job-model" aria-label={t('job.model')} value={model} onChange={(e) => setModel(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="label block mb-1.5">{t('job.status')}</label>
          <div className="grid grid-cols-3 gap-1.5">
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                data-testid={`job-status-${s}`}
                aria-pressed={status === s}
                onClick={() => setStatus(s)}
                className={cls('tap min-h-[44px] rounded-[12px] border px-1.5 py-1.5 text-[12px] font-bold leading-tight', status === s ? 'border-accent bg-accent text-white' : 'border-hairline bg-inset text-ink')}
              >
                {statusLabel(s)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="label block mb-1.5">{t('job.tags')}</label>
          <div className="flex flex-wrap gap-1.5" data-testid="job-tags">
            {ALL_TAGS.map((tg) => {
              const on = tags.includes(tg);
              const def = TAG_DEFS[tg];
              return (
                <button
                  key={tg}
                  type="button"
                  data-testid={`job-tag-${tg}`}
                  aria-pressed={on}
                  onClick={() => toggleTag(tg)}
                  className={cls('tap min-h-[44px] rounded-full border px-3 py-1.5 text-[12px] font-bold', on ? 'border-accent bg-accentSoft text-accent' : 'border-hairline bg-inset text-ink2')}
                >
                  {lang === 'uz' ? `${def.ko} · ${def.uz}` : def.ko}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="label block mb-1">{t('job.note')}</label>
          <input className="field" data-testid="job-note" aria-label={t('job.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {NOTE_CHIPS.map((c) => (
              <button key={c} type="button" data-testid={`job-note-chip-${c}`} onClick={() => addNoteChip(c)} className="min-h-[44px] rounded-full border border-hairline bg-inset px-3 py-1.5 text-[12px] font-bold text-ink2">
                {c}
              </button>
            ))}
          </div>
        </div>

        {err ? <p className="text-[13px] font-semibold text-bad" data-testid="job-error">{err}</p> : null}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            className={cls('btn-quiet !min-h-[48px] !px-3 text-[13px]', confirmDelete ? 'border-bad bg-badSoft text-bad' : 'text-bad')}
            data-testid="job-delete"
            disabled={busy}
            onClick={() => void remove()}
          >
            <Trash2 size={14} /> {confirmDelete ? t('job.delete_confirm') : t('job.delete')}
          </button>
          <span className="flex-1" />
          <button type="button" className="btn-quiet !min-h-[48px] !px-3 text-[13px]" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className="btn-primary !min-h-[48px] !px-4 text-[13.5px]" data-testid="job-save" disabled={busy} onClick={() => void save()}>
            <Check size={14} /> {t('common.save')}
          </button>
        </div>
        <p className="t-caption flex items-center gap-1.5 text-ink3"><Pencil size={11} /> #{job.route_order} · {job.started_at ? new Date(job.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</p>
      </div>
    </Sheet>
  );
}
