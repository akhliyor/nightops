import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../lib/store';
import { SAMPLE_DISPATCH, SAMPLE_DISPATCH_2, parseDispatch, normalizePlate } from '../shared/parser';
import { TAG_DEFS } from '../shared/glossary';
import type { ParsedJob, TagKey } from '../shared/types';
import { Sheet, TagPill } from './ui';
import { cls, uid } from '../lib/utils';

interface Props {
  onSaved: (shiftId: string) => void;
  autoSample?: boolean;
}

const ALL_TAGS = Object.keys(TAG_DEFS) as TagKey[];

export function ParsePanel({ onSaved, autoSample = false }: Props) {
  const { t, building, lang, saveDispatch, showToast } = useApp();
  const [raw, setRaw] = useState('');
  const [source, setSource] = useState<'sample1' | 'sample2' | ''>('');
  const [jobs, setJobs] = useState<ParsedJob[]>([]);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [parseMs, setParseMs] = useState<number | null>(null);
  const [policy, setPolicy] = useState<'default' | 'my_floor' | 'text'>('default');
  const [shiftMessage, setShiftMessage] = useState('');
  const [editing, setEditing] = useState<ParsedJob | null>(null);
  const [saving, setSaving] = useState(false);
  const [rawOpen, setRawOpen] = useState<Record<string, boolean>>({});
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (autoSample) loadSample(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runParse = (text: string) => {
    if (!building) return;
    const t0 = performance.now();
    const res = parseDispatch(text, {
      floorAlias: building.floor_alias,
      floorOrder: building.floor_order,
      zones: building.floors[0]?.zones.map((z) => z.code),
    });
    setParseMs(Math.round((performance.now() - t0) * 10) / 10);
    setJobs(res.jobs);
    setUnresolved(res.unresolved);
    setRawOpen({});
  };

  useEffect(() => {
    if (timer.current) window.clearTimeout(timer.current);
    if (!raw.trim()) { setJobs([]); setUnresolved([]); setParseMs(null); return; }
    timer.current = window.setTimeout(() => runParse(raw), 300);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, building?.slug]);

  const loadSample = (n: 1 | 2) => {
    const text = n === 1 ? SAMPLE_DISPATCH : SAMPLE_DISPATCH_2;
    setSource(n === 1 ? 'sample1' : 'sample2');
    setRaw(text);
    runParse(text);
    showToast(t('disp.loaded_sample'));
  };

  const summary = useMemo(() => {
    const carCount = jobs.length;
    const floors = [...new Set(jobs.map((j) => j.floor))].sort();
    const tags = new Set<string>();
    jobs.forEach((j) => j.tags.forEach((x) => tags.add(x)));
    const review = jobs.filter((j) => j.needs_review).length;
    return { carCount, floors, tags: tags.size, review, unresolved: unresolved.length };
  }, [jobs, unresolved]);

  const updateJob = (tempId: string, patch: Partial<ParsedJob>) => {
    setJobs((prev) => prev.map((j) => (j.temp_id === tempId ? { ...j, ...patch } : j)));
  };

  const submit = async () => {
    if (!jobs.length || saving) return;
    setSaving(true);
    try {
      const id = await saveDispatch(raw, jobs, policy, shiftMessage.trim() || undefined);
      showToast(t('disp.saved_toast'));
      onSaved(id);
    } catch (e: any) {
      showToast(e?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  if (!building) return null;
  const floorCodes = [...building.floors].map((f) => f.code).sort();

  return (
    <div>
      <div className="card p-4">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <label className="label block" htmlFor="dispatch-raw">{t('disp.paste_label')}</label>
            <p className="text-[11px] text-muted mt-0.5">{t('disp.paste_hint')}</p>
          </div>
          <span className="chip bg-white/5 text-muted border border-line">{t('common.optional')}: 📋</span>
        </div>
        <textarea
          id="dispatch-raw"
          data-testid="dispatch-textarea"
          className="w-full min-h-[148px] rounded-2xl bg-surface2 border border-line p-3.5 text-[15px] leading-relaxed font-medium focus:outline-none focus:ring-2 focus:ring-cyan/40"
          placeholder={t('disp.paste_ph')}
          value={raw}
          onChange={(e) => { setRaw(e.target.value); setSource(''); }}
          spellCheck={false}
        />
        <div className="flex flex-wrap gap-2 mt-2.5">
          <button className="btn-ghost !min-h-[44px] text-sm" data-testid="dispatch-sample1" onClick={() => loadSample(1)}>📋 {t('disp.sample')}</button>
          <button className="btn-ghost !min-h-[44px] text-sm" data-testid="dispatch-sample2" onClick={() => loadSample(2)}>{t('disp.sample2')}</button>
          {raw ? <button className="btn-soft !min-h-[44px] text-sm" onClick={() => { setRaw(''); setSource(''); }}>{t('disp.clear')}</button> : null}
        </div>
      </div>

      {jobs.length > 0 && (
        <div className="mt-4 animate-riseIn">
          <div className="flex flex-wrap gap-2 mb-3 items-center">
            <span className="chip bg-emerald/15 text-emerald border border-emerald/40" data-testid="parse-count">{t('disp.summary_cars', { n: summary.carCount })}</span>
            <span className="chip bg-cyan/15 text-cyan border border-cyan/40">{summary.floors.join(' · ')}</span>
            <span className="chip bg-violet/15 text-violet border border-violet/40">{t('disp.summary_tags', { n: summary.tags })}</span>
            {summary.unresolved > 0 && <span className="chip bg-amber/15 text-amber border border-amber/40">{t('disp.summary_unresolved', { n: summary.unresolved })}</span>}
            {parseMs != null && <span className="chip bg-white/5 text-muted border border-line">{t('disp.parse_time', { n: parseMs })} ↗</span>}
          </div>

          {unresolved.length > 0 && (
            <div className="card-flat border-amber/40 bg-amber/5 p-3 mb-3">
              <div className="text-xs font-bold text-amber uppercase tracking-wide mb-1">⚠ {t('disp.unresolved')}</div>
              {unresolved.map((u, i) => (
                <div key={i} className="text-xs text-amber/90 leading-relaxed break-words">• {u}</div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {jobs.map((j, idx) => {
              const floorShort = j.floor.replace('B', '');
              const open = rawOpen[j.temp_id];
              return (
                <div key={j.temp_id} data-testid="parsed-job" className={cls('card-flat p-3', j.needs_review && 'border-amber/50')}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-muted tabular">#{String(idx + 1).padStart(2, '0')}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-cyan/15 text-cyan font-extrabold text-sm border border-cyan/30">{j.floor}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-emerald/15 text-emerald font-extrabold text-sm border border-emerald/30">{j.pillar || '—'}</span>
                    {j.plate ? (
                      <span className="px-2 py-0.5 rounded-lg bg-white/10 font-extrabold text-base tracking-wide">{j.plate}</span>
                    ) : (
                      <span className="chip bg-danger/15 text-danger border border-danger/40">{t('q.no_plate')}</span>
                    )}
                    {j.needs_review && <span className="chip bg-amber/15 text-amber border border-amber/40">{t('disp.review_needed')}</span>}
                    <span className="ml-auto text-[10px] text-muted tabular">{t('disp.confidence', { n: Math.round((j.confidence || 0) * 100) })}</span>
                  </div>
                  {j.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {j.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}
                    </div>
                  )}
                  {j.model_text && <div className="text-xs text-cyan mt-1.5 font-semibold">🚗 {j.model_text}</div>}
                  {j.note_original && <div className="text-xs text-muted mt-1">✎ {j.note_original}</div>}
                  <div className="flex gap-2 mt-2.5">
                    <button className="btn-soft !min-h-[40px] !px-3 text-xs flex-1" data-testid="edit-parsed" onClick={() => setEditing(j)}>✎ {t('disp.edit_job')}</button>
                    <button className="btn-soft !min-h-[40px] !px-3 text-xs" onClick={() => setRawOpen((p) => ({ ...p, [j.temp_id]: !p[j.temp_id] }))}>{t('disp.raw_line')}</button>
                    <button className="btn-soft !min-h-[40px] !px-3 text-xs text-danger" onClick={() => setJobs((prev) => prev.filter((x) => x.temp_id !== j.temp_id))}>{t('disp.delete_job')}</button>
                  </div>
                  {open && <div className="mt-2 text-[11px] font-mono text-muted bg-black/30 rounded-xl p-2 break-all">{j.raw_line}</div>}
                </div>
              );
            })}
          </div>

          <div className="card p-4 mt-4">
            <div className="label mb-2">{t('disp.route_policy')}</div>
            <div className="grid grid-cols-3 gap-2 mb-4">
              {([
                ['default', t('disp.policy_default')],
                ['my_floor', t('disp.policy_my_floor')],
                ['text', t('disp.policy_text')],
              ] as const).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setPolicy(val)}
                  className={cls('min-h-[46px] rounded-2xl text-xs font-bold border px-2 leading-tight', policy === val ? 'bg-cyan/15 border-cyan/60 text-cyan' : 'bg-surface2 border-line text-ink')}
                >{label}</button>
              ))}
            </div>
            <label className="label block mb-1.5">{t('disp.shift_message')}</label>
            <input className="input mb-4" placeholder={t('disp.shift_message_ph')} value={shiftMessage} onChange={(e) => setShiftMessage(e.target.value)} />
            <button className="btn-primary w-full !min-h-[56px] text-base" data-testid="dispatch-save" onClick={submit} disabled={saving || jobs.length === 0}>
              {saving ? t('common.loading') : t('disp.build_route')}
            </button>
            <p className="text-[11px] text-muted mt-2">{t('disp.reassign_note')}</p>
          </div>
        </div>
      )}

      {jobs.length === 0 && raw.trim().length > 0 && parseMs != null && (
        <div className="card p-4 mt-4 text-sm text-muted">{t('disp.no_jobs')}</div>
      )}

      <Sheet open={!!editing} onClose={() => setEditing(null)} title={t('disp.edit_job')}>
        {editing && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label block mb-1">{t('disp.floor')}</label>
                <select
                  className="input"
                  value={editing.floor}
                  onChange={(e) => updateJob(editing.temp_id, { floor: e.target.value })}
                >
                  {floorCodes.map((fc) => <option key={fc} value={fc}>{fc}</option>)}
                </select>
              </div>
              <div>
                <label className="label block mb-1">{t('disp.pillar')}</label>
                <input
                  className="input uppercase"
                  value={editing.pillar}
                  onChange={(e) => updateJob(editing.temp_id, { pillar: e.target.value.toUpperCase() })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label block mb-1">{t('disp.plate')}</label>
                <input
                  className="input"
                  value={editing.plate ?? ''}
                  onChange={(e) => {
                    const rawPlate = e.target.value;
                    const np = rawPlate ? normalizePlate(rawPlate) : null;
                    updateJob(editing.temp_id, { plate: np?.display ?? null, plate_key: np?.key ?? null });
                  }}
                />
              </div>
              <div>
                <label className="label block mb-1">{t('disp.model')}</label>
                <input className="input" value={editing.model_text ?? ''} onChange={(e) => updateJob(editing.temp_id, { model_text: e.target.value || null })} />
              </div>
            </div>
            <div>
              <label className="label block mb-1">{t('disp.note')}</label>
              <input className="input" value={editing.note_original ?? ''} onChange={(e) => updateJob(editing.temp_id, { note_original: e.target.value || null })} />
            </div>
            <div>
              <label className="label block mb-1.5">{t('disp.tags')}</label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_TAGS.filter((tg) => tg !== 'cannot_locate').map((tg) => {
                  const on = editing.tags.includes(tg);
                  return (
                    <button
                      key={tg}
                      onClick={() => updateJob(editing.temp_id, { tags: on ? editing.tags.filter((x) => x !== tg) : [...editing.tags, tg] })}
                      className={cls('rounded-full border px-3 py-1.5 text-xs font-semibold', on ? 'bg-cyan/20 border-cyan/60 text-cyan' : 'bg-surface2 border-line text-muted')}
                    >
                      {TAG_DEFS[tg].icon} {TAG_DEFS[tg].ko}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button className="btn-ghost flex-1" onClick={() => setEditing(null)}>{t('common.cancel')}</button>
              <button className="btn-primary flex-1" onClick={() => { setEditing(null); updateJob(editing.temp_id, { needs_review: false }); }}>{t('common.save')}</button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
