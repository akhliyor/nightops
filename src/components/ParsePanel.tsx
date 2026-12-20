import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../lib/store';
import { SAMPLE_DISPATCH, SAMPLE_DISPATCH_2, parseDispatch, normalizePlate } from '../shared/parser';
import { TAG_DEFS, matchTags } from '../shared/glossary';
import { teamApi } from '../lib/api';
import { WorkerPickChip } from './WorkerBadge';
import type { ParsedJob, TagKey } from '../shared/types';
// Motion respects prefers-reduced-motion (global rule in styles.css).
import { Sheet, TagPill } from './ui';
import { Car, ClipboardList, Pencil, TriangleAlert } from 'lucide-react';
import { cls, uid } from '../lib/utils';

interface Props {
  onSaved: (shiftId: string) => void;
  autoSample?: boolean;
  /** v3.0.14 — append new cars to an existing shift (never resets cars already done). */
  mode?: 'new' | 'append';
  shiftId?: string | null;
}

const ALL_TAGS = Object.keys(TAG_DEFS) as TagKey[];
const KO_CHIPS: Array<{ label: string; tag: TagKey }> = [
  { label: '기스주의', tag: 'scratch_caution' }, { label: 'Wax 세차', tag: 'wax' }, { label: '전체유리', tag: 'all_glass' },
  { label: '하단 신경', tag: 'lower_body' }, { label: '휠 집중', tag: 'wheel' }, { label: '스티커', tag: 'sticker' }, { label: '실내 포함', tag: 'interior' },
  { label: '세차 신경', tag: 'extra_care' },
];

export function ParsePanel({ onSaved, autoSample = false, mode = 'new', shiftId = null }: Props) {
  const { t, building, lang, session, saveDispatch, mergeDispatch, showToast } = useApp();
  const isAppend = mode === 'append' && !!shiftId;
  const [workers, setWorkers] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [assigneeId, setAssigneeId] = useState('');
  const [raw, setRaw] = useState('');

  useEffect(() => {
    if (!session || session.token === 'local') return;
    (async () => {
      try {
        const data = await teamApi(session.token);
        const list = (data?.members || []).filter((m: any) => m.role === 'worker' || (data?.members || []).length === 1);
        setWorkers(list.map((m: any) => ({ id: m.id, name: m.name, role: m.role })));
      } catch { /* ignore */ }
    })();
  }, [session]);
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

  // Demo/sample dispatch text is Demo-only — a real workspace starts clean from the manager's own paste.
  const isDemo = !!session?.demo;

  useEffect(() => {
    if (autoSample && isDemo) loadSample(1);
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

  /** v3.0.14 — rebuild dispatch text from the (possibly edited) parsed jobs so the server adds exactly these cars. */
  const jobsToText = (list: ParsedJob[]): string => list.map((j) => {
    const floorNum = (j.floor || '').replace(/^B/, '');
    const tagWords = (j.tags || []).map((tg) => TAG_DEFS[tg]?.ko || '').filter(Boolean).join(' ');
    return [
      `${floorNum}층`, j.pillar, j.plate || '',
      j.note_original || '', tagWords,
      j.model_text ? `= ${j.model_text}` : '',
    ].filter(Boolean).join(' ');
  }).join('\n');

  const submit = async () => {
    if (!jobs.length || saving) return;
    setSaving(true);
    try {
      if (isAppend && shiftId) {
        const res = await mergeDispatch(shiftId, jobsToText(jobs), assigneeId || null);
        if (res.added_count > 0) {
          showToast(t('append.saved', { n: res.added_count, total: res.total ?? '' }));
          setRaw('');
          setJobs([]);
          onSaved(shiftId);
        } else {
          showToast(t('append.none'));
        }
        return;
      }
      const assignee = assigneeId ? (workers.find((w) => w.id === assigneeId) || null) : null;
      const id = await saveDispatch(raw, jobs, policy, shiftMessage.trim() || undefined, assignee);
      showToast(t('disp.saved_toast'));
      onSaved(id);
    } catch (e: any) {
      showToast(e?.message || t('auth.error'));
    } finally {
      setSaving(false);
    }
  };

  if (!building) return null;
  const floorCodes = [...building.floors].map((f) => f.code).sort();

  return (
    <div>
      {isAppend && (
        <div className="mb-3 flex items-start gap-2 rounded-[14px] border border-accent/35 bg-accentSoft px-3 py-2.5 text-[12.5px] font-semibold text-accent" data-testid="append-mode-hint">
          <ClipboardList size={14} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1 leading-snug">{t('append.mode_hint')}</span>
        </div>
      )}
      <div className="card p-4">
        <div className="flex items-start justify-between gap-2 mb-2">
          <div>
            <label className="label block" htmlFor="dispatch-raw">{t('disp.paste_label')}</label>
            <p className="text-[11px] text-ink2 mt-0.5">{t('disp.paste_hint')}</p>
          </div>
          <span className="chip bg-inset text-ink2 border border-hairline"><ClipboardList size={12} /> {t('common.optional')}</span>
        </div>
        <textarea
          id="dispatch-raw"
          data-testid="dispatch-textarea"
          className="w-full min-h-[148px] rounded-[14px] bg-inset border border-hairline p-3.5 text-[16px] leading-relaxed font-medium placeholder:text-ink3 focus:outline-none focus:ring-2 focus:ring-accent/40"
          placeholder={t('disp.paste_ph')}
          value={raw}
          onChange={(e) => { setRaw(e.target.value); setSource(''); }}
          spellCheck={false}
        />
        <div className="flex flex-wrap gap-2 mt-2.5">
          {isDemo ? (
            <>
              <button className="btn-quiet !min-h-[44px] text-sm" data-testid="dispatch-sample1" onClick={() => loadSample(1)}><ClipboardList size={14} /> {t('disp.sample')}</button>
              <button className="btn-quiet !min-h-[44px] text-sm" data-testid="dispatch-sample2" onClick={() => loadSample(2)}>{t('disp.sample2')}</button>
            </>
          ) : null}
          {raw ? <button className="btn-quiet !min-h-[44px] text-sm" onClick={() => { setRaw(''); setSource(''); }}>{t('disp.clear')}</button> : null}
        </div>
      </div>

      {jobs.length > 0 && (
        <div className="mt-4 animate-riseIn">
          <div className="flex flex-wrap gap-2 mb-3 items-center">
            <span className="chip bg-accentSoft text-accent border border-accentEdge" data-testid="parse-count">{t('disp.summary_cars', { n: summary.carCount })}</span>
            <span className="chip bg-routeSoft text-route border border-route/30">{summary.floors.join(' · ')}</span>
            <span className="chip bg-routeSoft text-route border border-route/30">{t('disp.summary_tags', { n: summary.tags })}</span>
            {summary.unresolved > 0 && <span className="chip chip-warn border border-warn/40">{t('disp.summary_unresolved', { n: summary.unresolved })}</span>}
            {parseMs != null && <span className="chip bg-inset text-ink2 border border-hairline">{t('disp.parse_time', { n: parseMs })}</span>}
          </div>

          {unresolved.length > 0 && (
            <div className="card-inset border-warn/40 bg-warn/5 p-3 mb-3">
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-warn"><TriangleAlert size={12} /> {t('disp.unresolved')}</div>
              {unresolved.map((u, i) => (
                <div key={i} className="text-xs text-warn leading-relaxed break-words">• {u}</div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {jobs.map((j, idx) => {
              const floorShort = j.floor.replace('B', '');
              const open = rawOpen[j.temp_id];
              return (
                <div key={j.temp_id} data-testid="parsed-job" className={cls('card-inset p-3', j.needs_review && 'border-warn/50')}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-ink2 tabular">#{String(idx + 1).padStart(2, '0')}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-routeSoft text-route font-bold text-sm border border-route/30">{j.floor}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-accentSoft text-accent font-bold text-sm border border-accentEdge">{j.pillar || '—'}</span>
                    {j.plate ? (
                      <span className="px-2 py-0.5 rounded-lg bg-inset font-bold text-base tracking-wide">{j.plate}</span>
                    ) : (
                      <span className="chip chip-bad">{t('q.no_plate')}</span>
                    )}
                    {j.needs_review && <span className="chip chip-warn">{t('disp.review_needed')}</span>}
                    <span className="ml-auto text-[10px] text-ink2 tabular">{t('disp.confidence', { n: Math.round((j.confidence || 0) * 100) })}</span>
                  </div>
                  {j.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {j.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}
                    </div>
                  )}
                  {j.model_text && <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-route"><Car size={12} /> {j.model_text}</div>}
                  {j.note_original && <div className="mt-1 flex items-start gap-1.5 text-xs text-ink2"><Pencil size={12} className="mt-0.5 shrink-0" /> <span>{j.note_original}</span></div>}
                  <div className="mt-2.5 flex gap-2">
                    <button className="btn-quiet !min-h-[44px] !px-3 text-xs flex-1" data-testid="edit-parsed" onClick={() => setEditing(j)}><Pencil size={12} /> {t('disp.edit_job')}</button>
                    <button className="btn-quiet !min-h-[44px] !px-3 text-xs" onClick={() => setRawOpen((p) => ({ ...p, [j.temp_id]: !p[j.temp_id] }))}>{t('disp.raw_line')}</button>
                    <button className="btn-quiet !min-h-[44px] !px-3 text-xs text-bad" onClick={() => setJobs((prev) => prev.filter((x) => x.temp_id !== j.temp_id))}>{t('disp.delete_job')}</button>
                  </div>
                  {open && <div className="mt-2 text-[11px] font-mono text-ink2 bg-inset rounded-xl p-2 break-all">{j.raw_line}</div>}
                </div>
              );
            })}
          </div>

          <div className="card p-4 mt-4">
            {!isAppend && (
              <>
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
                      className={cls('min-h-[46px] rounded-[14px] text-xs font-bold border px-2 leading-tight', policy === val ? 'bg-routeSoft border-route/60 text-route' : 'bg-inset border-hairline text-ink')}
                    >{label}</button>
                  ))}
                </div>
              </>
            )}
            {workers.length > 0 && (
              <div className="mb-4" data-testid="dispatch-assign">
                <label className="label block mb-1.5">{t('team.assign')}</label>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" data-testid="dispatch-assign-none" onClick={() => setAssigneeId('')} className={cls('tap inline-flex min-h-[44px] items-center rounded-full border px-3 text-[12px] font-bold', !assigneeId ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink2')}>
                    {t('team.assign_unassigned')}
                  </button>
                  {workers.map((w) => (
                    <WorkerPickChip key={w.id} name={w.name} seed={w.id} selected={assigneeId === w.id} onClick={() => setAssigneeId(w.id)} testid={`dispatch-assign-${w.id}`} />
                  ))}
                </div>
                <p className="t-caption mt-1.5 text-ink3">{t('disp.reassign_note')}</p>
              </div>
            )}
            {!isAppend && (
              <>
                <label className="label block mb-1.5" htmlFor="dispatch-shift-message">{t('disp.shift_message')}</label>
                <input id="dispatch-shift-message" className="field mb-4" aria-label={t('disp.shift_message')} placeholder={t('disp.shift_message_ph')} value={shiftMessage} onChange={(e) => setShiftMessage(e.target.value)} />
              </>
            )}
            <button className="btn-primary w-full !min-h-[56px] text-base" data-testid={isAppend ? 'dispatch-append' : 'dispatch-save'} onClick={submit} disabled={saving || jobs.length === 0}>
              {saving ? t('common.loading') : isAppend ? t('append.submit', { n: jobs.length }) : t('disp.build_route')}
            </button>
            <p className="text-[11px] text-ink2 mt-2">{t('disp.reassign_note')}</p>
          </div>
        </div>
      )}

      {jobs.length === 0 && raw.trim().length > 0 && parseMs != null && (
        <div className="card p-4 mt-4 text-sm text-ink2">{t('disp.no_jobs')}</div>
      )}

      <Sheet open={!!editing} onClose={() => setEditing(null)} title={t('disp.edit_job')}>
        {editing && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label block mb-1">{t('disp.floor')}</label>
                <select
                  className="field"
                  aria-label={t('disp.floor')}
                  value={editing.floor}
                  onChange={(e) => updateJob(editing.temp_id, { floor: e.target.value })}
                >
                  {floorCodes.map((fc) => <option key={fc} value={fc}>{fc}</option>)}
                </select>
              </div>
              <div>
                <label className="label block mb-1">{t('disp.pillar')}</label>
                <input
                  className="field uppercase"
                  aria-label={t('disp.pillar')}
                  value={editing.pillar}
                  onChange={(e) => updateJob(editing.temp_id, { pillar: e.target.value.toUpperCase() })}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label block mb-1">{t('disp.plate')}</label>
                <input
                  className="field"
                  aria-label={t('disp.plate')}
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
                <input className="field" aria-label={t('disp.model')} value={editing.model_text ?? ''} onChange={(e) => updateJob(editing.temp_id, { model_text: e.target.value || null })} />
              </div>
            </div>
            <div>
              <label className="label block mb-1">{t('disp.note')}</label>
              <input className="field" aria-label={t('disp.note')} value={editing.note_original ?? ''} onChange={(e) => updateJob(editing.temp_id, { note_original: e.target.value || null })} />
              <div className="mt-2 flex flex-wrap gap-1.5" data-testid="ko-instruction-chips">
                {KO_CHIPS.map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    data-testid={`ko-chip-${c.tag}`}
                    onClick={() => {
                      const note = editing.note_original || '';
                      const nextNote = note.includes(c.label) ? note : (note ? `${note} · ${c.label}` : c.label);
                      const auto = matchTags(nextNote);
                      updateJob(editing.temp_id, { note_original: nextNote, tags: Array.from(new Set([...editing.tags, ...auto, c.tag])) });
                    }}
                    className="min-h-[44px] rounded-full border border-hairline bg-inset px-3 py-1.5 text-[12px] font-bold text-ink2"
                  >{c.label}</button>
                ))}
              </div>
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
                      aria-pressed={on}
                      className={cls('min-h-[44px] rounded-full border px-3 py-1.5 text-xs font-semibold', on ? 'bg-routeSoft border-route/60 text-route' : 'bg-inset border-hairline text-ink2')}
                    >
                      {TAG_DEFS[tg].ko}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <button className="btn-quiet flex-1" onClick={() => setEditing(null)}>{t('common.cancel')}</button>
              <button className="btn-primary flex-1" onClick={() => { setEditing(null); updateJob(editing.temp_id, { needs_review: false }); }}>{t('common.save')}</button>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
