import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../lib/store';
import { useCompass, useGeolocation } from '../../lib/hooks';
import { Map3D } from '../../components/Map3D';
import { TagPill, Sheet } from '../../components/ui';
import { optimizeRoute, pillarPosition, metersBetween, parsePillar, WALK_M_PER_SEC } from '../../shared/route';
import { zonesByFloor } from '../../shared/catalog';
import type { Job } from '../../shared/types';
import { cls, clamp, statusColor } from '../../lib/utils';

export function RouteTab() {
  const { t, lang, building, jobs, vehicles, workerPos, setWorkerPos, resortFromHere, jobEvent, showToast } = useApp();
  const [view, setView] = useState<'map' | 'list'>('map');
  const [focusFloor, setFocusFloor] = useState<string | null>(null);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [snapOpen, setSnapOpen] = useState(false);
  const [snapFloor, setSnapFloor] = useState('B5');
  const [snapZone, setSnapZone] = useState('A');
  const [snapNum, setSnapNum] = useState('01');
  const gps = useGeolocation();
  const compass = useCompass();

  useEffect(() => { gps.start(); /* best-effort live GPS */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ordered = useMemo(() => [...jobs].sort((a, b) => a.route_order - b.route_order), [jobs]);
  const current = ordered.find((j) => j.status === 'in_progress') || ordered.find((j) => j.status === 'queued') || null;
  const upcoming = ordered.filter((j) => j.status === 'queued' || j.status === 'in_progress');

  const floorsSorted = building ? [...building.floors].sort((a, b) => a.level_order - b.level_order) : [];
  const floorZones = building ? zonesByFloor(building) : {};

  const walkMin = useMemo(() => {
    if (!building) return 0;
    const res = optimizeRoute({
      jobs: ordered.map((j) => ({ ...j })),
      floorOrder: building.floor_order ?? floorsSorted.map((f) => f.code).reverse(),
      zonesByFloor: floorZones, serpentine: true,
      workerStart: workerPos ? { floor_code: workerPos.floor_code, pillar_code: workerPos.pillar_code } : null,
      startFromMyFloor: !!workerPos,
    });
    return Math.round(res.total_walk_sec / 60);
  }, [building, ordered, floorZones, workerPos]);

  // distance & arrow to next car
  const nav = useMemo(() => {
    if (!building || !current) return null;
    const targetZones = floorZones[current.floor_code] || [];
    const target = pillarPosition(targetZones, current.pillar_code);
    if (!workerPos) return { noPos: true, target };
    const fromZones = floorZones[workerPos.floor_code] || [];
    const from = pillarPosition(fromZones, workerPos.pillar_code);
    if (workerPos.floor_code !== current.floor_code) {
      return { floorChange: true, target, floor: current.floor_code };
    }
    const dist = Math.max(1.5, Math.round(metersBetween(from, target)));
    const dx = (target.x - from.x) * 96; // meters east
    const dy = (target.y - from.y) * 64; // meters south
    const bearing = (Math.atan2(dx, -dy) * 180) / Math.PI; // 0 = up/north in floor plan
    const rel = compass.heading != null ? bearing - compass.heading : bearing;
    return { dist, bearing, rel, target };
  }, [building, current, workerPos, floorZones, compass.heading]);

  const openSnap = () => {
    setSnapFloor(workerPos?.floor_code || current?.floor_code || floorsSorted[floorsSorted.length - 1]?.code || 'B1');
    setSnapZone(parsePillar(workerPos?.pillar_code || current?.pillar_code || 'A01').zone || 'A');
    setSnapNum(String(parsePillar(workerPos?.pillar_code || current?.pillar_code || 'A01').num).padStart(2, '0'));
    setSnapOpen(true);
  };

  const applySnap = async () => {
    const pillar = `${snapZone.toUpperCase()}${snapNum.padStart(2, '0')}`;
    await setWorkerPos({
      floor_code: snapFloor, pillar_code: pillar, ts: Date.now(), source: 'snap',
      gps: gps.gps ? { lat: gps.gps.lat, lng: gps.gps.lng, accuracy: gps.gps.accuracy } : undefined,
    });
    setSnapOpen(false);
    setFocusFloor(snapFloor);
    showToast(`${t('route.saved_position')} · ${snapFloor} ${pillar}`);
  };

  const snapZoneDef = floorZones[snapFloor]?.find((z) => z.code === snapZone);
  const snapRange = snapZoneDef ? [
    parsePillar(snapZoneDef.pillar_start).num,
    parsePillar(snapZoneDef.pillar_end).num,
  ] : [1, 30];
  const pillarOptions = useMemo(() => {
    const [lo, hi] = snapRange;
    const out: string[] = [];
    for (let n = Math.min(lo, hi); n <= Math.max(lo, hi); n++) out.push(String(n).padStart(2, '0'));
    return out;
  }, [snapRange[0], snapRange[1]]);

  if (!building) return null;

  const legend = [
    ['#8FA2B7', t('route.legend_queued')],
    ['#22D3EE', t('route.legend_next')],
    ['#22C55E', t('route.legend_done')],
    ['#FF5A5F', t('route.legend_issue')],
    ['#22D3EE', t('route.legend_you')],
  ];

  const nextMem = current ? vehicles.find((v) => v.plate_key === (current.plate_key || (current.plate || '').replace(/[^0-9]/g, ''))) : null;

  return (
    <div className="px-4 pt-2 pb-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">{t('route.title')}</h1>
          <p className="text-[11px] text-muted">{t('route.est_walk', { n: walkMin })} · {t('route.stops', { n: upcoming.length })}</p>
        </div>
        <div className="flex rounded-2xl border border-line bg-surface2 p-1">
          {(['map', 'list'] as const).map((v) => (
            <button
              key={v}
              data-testid={`route-view-${v}`}
              onClick={() => setView(v)}
              className={cls('px-4 py-2 rounded-xl text-xs font-extrabold transition', view === v ? 'bg-cyan text-obsidian' : 'text-muted')}
            >
              {v === 'map' ? `🗺️ ${t('route.map3d')}` : `☰ ${t('route.list')}`}
            </button>
          ))}
        </div>
      </div>

      {view === 'map' ? (
        <div className="mb-3">
          <Map3D
            building={building}
            jobs={ordered}
            currentJobId={current?.id}
            workerPos={workerPos}
            focusFloor={focusFloor}
            onFocusFloor={setFocusFloor}
            onSelectJob={(j) => setSelectedJob(j)}
            height={400}
            lang={lang}
          />
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 mt-2 px-1">
            {legend.map(([c, label]) => (
              <span key={label} className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-muted">
                <span className="w-2 h-2 rounded-full" style={{ background: c }} />{label}
              </span>
            ))}
            <span className="ml-auto text-[10px] text-muted">{t('route.tap_pin')}</span>
          </div>
        </div>
      ) : (
        <div className="space-y-4 mb-3">
          {floorsSorted.slice().reverse().map((f) => {
            const fj = ordered.filter((j) => j.floor_code === f.code);
            if (!fj.length) return null;
            return (
              <div key={f.code}>
                <div className="flex items-center justify-between mb-1.5 px-1">
                  <span className="text-sm font-extrabold text-cyan">{f.code}</span>
                  <span className="text-[11px] text-muted">{t('route.stops', { n: fj.length })}</span>
                </div>
                <div className="space-y-1.5">
                  {fj.map((j) => (
                    <button
                      key={j.id}
                      data-testid="route-list-item"
                      onClick={() => setSelectedJob(j)}
                      className={cls(
                        'w-full card-flat px-3 py-2.5 flex items-center gap-3 text-left transition active:scale-[0.99]',
                        j.id === current?.id && 'border-cyan/60 bg-cyan/10',
                      )}
                    >
                      <span className="w-5 text-[11px] font-bold text-muted tabular">{j.route_order}</span>
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: j.id === current?.id ? '#22D3EE' : statusColor(j.status) }} />
                      <span className="text-sm font-extrabold text-cyan tabular w-14">{j.pillar_code || '—'}</span>
                      <span className="text-lg font-black tabular flex-1 truncate">{j.plate || (j.needs_review ? '⚠' : '—')}</span>
                      <span className="flex gap-1">
                        {j.tags.slice(0, 3).map((tg) => (
                          <span key={tg} className="w-2 h-2 rounded-full" style={{ background: tg === 'scratch_caution' ? '#FF5A5F' : tg === 'wax' ? '#FFB020' : '#A78BFA' }} />
                        ))}
                      </span>
                      <span className="text-[10px] font-bold text-muted uppercase">{j.status === 'queued' ? '' : j.status.replace('_', ' ')}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* hybrid underground positioning bar */}
      <div className="card p-4 mb-3" data-testid="hybrid-location-bar">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('route.pillar_snap')}</div>
          <button className="btn-cyan !min-h-[44px] !px-4 text-sm" data-testid="pillar-snap-open" onClick={openSnap}>
            📍 {workerPos ? t('route.at_pillar', { code: workerPos.pillar_code }) : t('route.set_location')}
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-surface2 border border-line p-2.5">
            <div className="text-[9px] font-bold uppercase text-muted">GPS</div>
            <div className={cls('text-xs font-extrabold mt-0.5', gps.gps ? 'text-emerald' : 'text-amber')}>
              {gps.gps ? t('route.gps_live') : t('route.gps_unavailable')}
            </div>
            {gps.gps ? <div className="text-[9px] text-muted">{t('route.gps_accuracy', { n: Math.round(gps.gps.accuracy ?? 0) })}</div> : <div className="text-[9px] text-muted">B2–B5 underground</div>}
          </div>
          <button className="rounded-2xl bg-surface2 border border-line p-2.5" onClick={() => compass.enable()}>
            <div className="text-[9px] font-bold uppercase text-muted">{t('route.heading')}</div>
            <div className="text-xs font-extrabold text-cyan mt-0.5">
              {compass.heading != null ? `${Math.round(compass.heading)}° ${dirName(compass.heading, t)}` : compass.enabled ? '—' : t('learn.tts')}
            </div>
            {!compass.enabled ? <div className="text-[9px] text-muted">compass</div> : null}
          </button>
          <div className="rounded-2xl bg-surface2 border border-line p-2.5">
            <div className="text-[9px] font-bold uppercase text-muted">{t('route.here_floor')}</div>
            <div className="text-xs font-extrabold text-ink mt-0.5">{workerPos ? `${workerPos.floor_code} · ${workerPos.pillar_code}` : t('route.no_location')}</div>
          </div>
        </div>
      </div>

      {/* next-car navigation card */}
      {current && (
        <div className="card p-4 mb-3" data-testid="route-next-card">
          <div className="flex items-center justify-between mb-2">
            <span className="label">{t('route.next_car')}</span>
            <span className="text-xs text-muted tabular">#{current.route_order}</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 rounded-full bg-cyan/10 border border-cyan/40 flex items-center justify-center relative shrink-0" data-testid="nav-arrow">
              {!nav?.noPos && !nav?.floorChange ? (
                <span className="text-4xl text-cyan transition-transform" style={{ transform: `rotate(${Math.round((nav?.rel as number) || 0)}deg)` }}>➤</span>
              ) : (
                <span className="text-3xl">🧭</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-2xl font-black text-cyan">{current.floor_code} · {current.pillar_code}</div>
              <div className="text-3xl font-black tabular">{current.plate || '—'}</div>
              <div className="text-xs text-muted truncate">{nextMem ? [nextMem.model, nextMem.color, nextMem.notes].filter(Boolean).join(' · ') : (current.model_text || '')}</div>
            </div>
            <div className="text-right shrink-0">
              {!nav ? null : nav.noPos ? (
                <div className="text-xs text-amber max-w-[110px]">{t('route.no_location')}</div>
              ) : nav.floorChange ? (
                <div className="text-sm font-extrabold text-amber">{t('route.floor_change_hint', { floor: nav.floor || '' })}</div>
              ) : (
                <>
                  <div className="text-2xl font-black text-emerald tabular" data-testid="nav-distance">{t('route.meters', { n: nav.dist ?? 0 })}</div>
                  <div className="text-[10px] text-muted">{t('route.distance_to_next')}</div>
                </>
              )}
            </div>
          </div>
          {current.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {current.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} />)}
            </div>
          )}
          <div className="flex gap-2 mt-3.5">
            {workerPos && (
              <button className="btn-soft flex-1 text-sm" data-testid="resort-here" onClick={async () => { await resortFromHere(); showToast(t('route.resort')); }}>
                ↻ {t('route.start_from_here')}
              </button>
            )}
            <button className="btn-primary flex-1 text-sm" data-testid="route-done" onClick={async () => {
              await jobEvent(current.id, { status: 'done', done_at: Date.now() });
              showToast(t('today.done_toast'));
            }}>✅ {t('today.done_next')}</button>
          </div>
        </div>
      )}

      {/* pillar snap sheet */}
      <Sheet open={snapOpen} onClose={() => setSnapOpen(false)} title={t('route.snap_title')}>
        <p className="text-sm text-muted mb-4">{t('route.snap_sub')}</p>
        <div className="mb-4">
          <div className="label mb-1.5">{t('route.select_floor')}</div>
          <div className="flex gap-1.5 flex-wrap">
            {floorsSorted.slice().reverse().map((f) => (
              <button key={f.code} onClick={() => setSnapFloor(f.code)} className={cls('btn !min-h-[44px] !px-4 border', snapFloor === f.code ? 'bg-cyan text-obsidian border-cyan' : 'bg-surface2 border-line')}>{f.code}</button>
            ))}
          </div>
        </div>
        <div className="mb-4">
          <div className="label mb-1.5">{t('route.select_zone')}</div>
          <div className="flex gap-1.5 flex-wrap">
            {(floorZones[snapFloor] || []).map((z) => (
              <button key={z.code} onClick={() => { setSnapZone(z.code); const lo = parsePillar(z.pillar_start).num; setSnapNum(String(lo).padStart(2, '0')); }} className={cls('w-12 h-12 rounded-2xl font-extrabold border', snapZone === z.code ? 'bg-cyan text-obsidian border-cyan' : 'bg-surface2 border-line')}>{z.code}</button>
            ))}
          </div>
        </div>
        <div className="mb-4">
          <div className="label mb-1.5">{t('route.select_pillar')}</div>
          <div className="flex items-center gap-3 mb-2">
            <span className="text-3xl font-black text-emerald tabular" data-testid="snap-pillar-preview">{snapZone}{snapNum}</span>
            <input
              type="range"
              className="flex-1"
              min={snapRange[0]}
              max={snapRange[1]}
              value={Number(snapNum) || snapRange[0]}
              onChange={(e) => setSnapNum(String(Number(e.target.value)).padStart(2, '0'))}
              data-testid="snap-pillar-range"
            />
          </div>
          <div className="grid grid-cols-8 gap-1.5 max-h-40 overflow-y-auto no-scrollbar">
            {pillarOptions.map((n) => (
              <button key={n} onClick={() => setSnapNum(n)} className={cls('h-10 rounded-xl text-xs font-extrabold border', snapNum === n ? 'bg-emerald text-obsidian border-emerald' : 'bg-surface2 border-line text-ink')}>{n}</button>
            ))}
          </div>
        </div>
        <button className="btn-primary w-full !min-h-[56px]" data-testid="snap-apply" onClick={applySnap}>📍 {t('route.snap_apply')}</button>
      </Sheet>

      {/* job detail sheet */}
      <Sheet open={!!selectedJob} onClose={() => setSelectedJob(null)} title={selectedJob ? `${selectedJob.floor_code} · ${selectedJob.pillar_code}` : ''}>
        {selectedJob && (
          <div>
            <div className="text-5xl font-black tabular mb-1">{selectedJob.plate || '—'}</div>
            <div className="text-sm text-muted mb-3">{selectedJob.model_text || vehicles.find((v) => v.plate_key === selectedJob.plate_key)?.model || ''}</div>
            <div className="flex flex-wrap gap-1.5 mb-3">
              {selectedJob.tags.map((tg) => <TagPill key={tg} tag={tg} lang={lang} size="md" />)}
            </div>
            {selectedJob.note_original && <div className="card-flat p-3 text-sm mb-3">✎ {selectedJob.note_original}</div>}
            <div className="text-xs text-muted mb-3">#{selectedJob.route_order} · {selectedJob.status} {selectedJob.duration_sec ? `· ${Math.round(selectedJob.duration_sec / 60)} min` : ''}</div>
            {selectedJob.status !== 'done' && (
              <button className="btn-primary w-full" onClick={async () => {
                const j = selectedJob;
                setSelectedJob(null);
                await jobEvent(j.id, { status: 'done', done_at: Date.now() });
                showToast(t('today.done_toast'));
              }}>✅ {t('today.done_next')}</button>
            )}
          </div>
        )}
      </Sheet>
    </div>
  );
}

function dirName(deg: number, t: (k: any) => string): string {
  const d = ((deg % 360) + 360) % 360;
  if (d >= 315 || d < 45) return t('route.compass_n');
  if (d < 135) return t('route.compass_e');
  if (d < 225) return t('route.compass_s');
  return t('route.compass_w');
}
